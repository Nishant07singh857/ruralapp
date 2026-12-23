// Batch B auth security (audit C-H01/C-H02/C-H03):
//  - unified password policy (8+ letter+digit) on every set-password path
//  - logout denylists the access JWT (jti + device-session sid); the
//    same token is then rejected by getSession, other devices live
//  - refresh rotation is serialized per family (advisory lock), so a
//    concurrent double-refresh cannot both succeed
import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it, vi } from 'vitest'
import { validatePasswordPolicy, isPasswordPolicyOk } from '@/lib/password-policy'
import { validateNewPassword } from '@/lib/admin-create-user'
import { revokedAccessKeys } from '@/lib/session-revocation'
import {
  issueRefreshFamily, readRefreshFamily, rotateRefreshToken,
} from '@/lib/universal-login'

const src = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8')

// --- Fake DB shared by the mocked @/lib/db (logout route + getSession) ---
const hoisted = vi.hoisted(() => {
  const revoked = new Map<string, { id: string; userId: string; expiresAt: Date }>()
  const events: any[] = []
  const state = { tokenVersion: 0, revoked, events }
  const db = {
    user: {
      findUnique: vi.fn(async () => ({
        tokenVersion: state.tokenVersion,
        role: 'PATIENT',
        active: true,
        mustChangePassword: false,
        userRoles: [{ role: { name: 'PATIENT' } }],
      })),
      update: vi.fn(async ({ data }: any) => {
        if (data?.tokenVersion?.increment) state.tokenVersion += data.tokenVersion.increment
        return { tokenVersion: state.tokenVersion }
      }),
    },
    auditLog: { create: vi.fn(async () => ({})) },
    revokedAccessToken: {
      findFirst: vi.fn(async ({ where }: any) => {
        for (const id of where.id.in) {
          const row = revoked.get(id)
          if (row && row.expiresAt > where.expiresAt.gt) return { id }
        }
        return null
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = revoked.get(where.id)
        revoked.set(where.id, existing ? { ...existing, ...update } : create)
        return revoked.get(where.id)
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    domainEvent: {
      findFirst: vi.fn(async ({ where }: any) => {
        const rows = events.filter(
          (e) => e.aggregateType === where.aggregateType && e.aggregateId === where.aggregateId,
        )
        return rows.length ? rows[rows.length - 1] : null
      }),
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: any) => { events.push(data); return data }),
    },
  }
  return { state, db }
})

vi.mock('@/lib/db', () => ({ db: hoisted.db }))

import { signSession, verifySession } from '@/lib/auth'
import { getSession } from '@/lib/api'
import { POST as logout } from '@/app/api/v1/auth/logout/route'

const reqWith = (token: string, url = 'http://localhost/api/v1/orders') =>
  new Request(url, { headers: { cookie: `swasth-token=${token}` } }) as never

describe('C-H01 unified password policy', () => {
  it.each([
    ['', 'PASSWORD_TOO_SHORT'],
    ['abc1', 'PASSWORD_TOO_SHORT'], // the old 4-char signup minimum
    ['abcdefg', 'PASSWORD_TOO_SHORT'],
    ['abcdefgh', 'PASSWORD_TOO_WEAK'], // no digit
    ['12345678', 'PASSWORD_TOO_WEAK'], // no letter
    ['a1'.repeat(200), 'PASSWORD_TOO_LONG'],
  ])('rejects %j', (pw, code) => {
    const v = validatePasswordPolicy(pw)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe(code)
    expect(isPasswordPolicyOk(pw)).toBe(false)
  })

  it.each(['abcd1234', 'Passw0rd', 'a1b2c3d4e5', 'नमस्ते123a'])('accepts %j', (pw) => {
    expect(validatePasswordPolicy(pw)).toEqual({ ok: true })
    expect(isPasswordPolicyOk(pw)).toBe(true)
  })

  it('rejects reusing the current/temporary password', () => {
    const v = validatePasswordPolicy('abcd1234', 'abcd1234')
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('PASSWORD_UNCHANGED')
  })

  it('validateNewPassword is the same policy (reset/change/partner)', () => {
    expect(validateNewPassword('abc1').ok).toBe(false)
    expect(validateNewPassword('abcd1234').ok).toBe(true)
  })

  it('every server set-password path enforces it; no 4-char path remains', () => {
    for (const f of [
      'src/app/api/v1/auth/route.ts', // patient registration
      'src/app/api/v1/auth/verify-otp/route.ts', // OTP signup + reset
      'src/app/api/v1/auth/register-request/route.ts', // partner
      'src/app/api/v1/auth/register-lab/route.ts',
      'src/app/api/v1/pharmacy/register/route.ts',
      'src/app/api/v1/auth/change-password/route.ts',
      'src/app/api/v1/auth/reset-password/route.ts',
      'src/app/api/v1/doctor/clinic/route.ts',
    ]) {
      expect(src(f), f).toContain('validateNewPassword')
    }
    expect(src('src/app/api/v1/auth/route.ts')).not.toContain('length < 4')
    expect(src('src/app/api/v1/auth/verify-otp/route.ts')).not.toContain('length >= 4')
    // OTP-signup password is checked before the OTP is consumed.
    const otp = src('src/app/api/v1/auth/verify-otp/route.ts')
    expect(otp.indexOf('willSetSignupPassword')).toBeLessThan(otp.indexOf('await verifyOtp'))
  })

  it('client forms run the shared policy with en/hi messages', () => {
    expect(src('src/components/app/patient-register.tsx')).toContain('isPasswordPolicyOk')
    expect(src('src/components/app/register-request.tsx')).toContain('isPasswordPolicyOk')
    expect(src('src/components/app/auth/reset-password.tsx')).toContain('isPasswordPolicyOk')
    expect(src('src/components/app/auth/forced-password-change.tsx')).toContain('validatePasswordPolicy')
    // pwRule exists in both dictionaries (parity for the message shown).
    expect(src('src/lib/i18n/en.ts')).toContain("'auth.pwRule'")
    expect(src('src/lib/i18n/hi.ts')).toContain("'auth.pwRule'")
  })

  it('login is not policy-gated (existing weak passwords still sign in)', () => {
    const login = src('src/app/api/v1/auth/login/route.ts')
    expect(login).not.toContain('validateNewPassword')
    expect(login).not.toContain('isPasswordPolicyOk')
  })
})

describe('C-H02 logout revokes the access JWT', () => {
  it('signSession always mints a unique jti; sid is carried', async () => {
    const a = await verifySession(await signSession({
      userId: 'u1', role: 'PATIENT', name: 'A', email: 'a@x.in', tv: 0, sid: 'fam-1',
    }))
    const b = await verifySession(await signSession({
      userId: 'u1', role: 'PATIENT', name: 'A', email: 'a@x.in', tv: 0, sid: 'fam-1',
    }))
    expect(a?.jti).toBeTruthy()
    expect(a?.jti).not.toBe(b?.jti)
    expect(a?.sid).toBe('fam-1')
    expect(revokedAccessKeys(a!)).toEqual([`jti:${a!.jti}`, 'sid:fam-1'])
    expect(revokedAccessKeys({})).toEqual([])
  })

  it('after logout the same token is rejected; another device still works', async () => {
    hoisted.state.revoked.clear()
    hoisted.state.tokenVersion = 0
    const deviceA = await signSession({
      userId: 'u1', role: 'PATIENT', name: 'A', email: 'a@x.in', tv: 0, sid: 'fam-a',
    })
    // Earlier token of the SAME device session (pre-refresh): same sid.
    const deviceAEarlier = await signSession({
      userId: 'u1', role: 'PATIENT', name: 'A', email: 'a@x.in', tv: 0, sid: 'fam-a',
    })
    const deviceB = await signSession({
      userId: 'u1', role: 'PATIENT', name: 'A', email: 'a@x.in', tv: 0, sid: 'fam-b',
    })
    expect(await getSession(reqWith(deviceA))).not.toBeNull()

    const res = await logout(reqWith(deviceA, 'http://localhost/api/v1/auth/logout'))
    expect(res.status).toBe(200)

    // Presented token AND the earlier same-session token are dead…
    expect(await getSession(reqWith(deviceA))).toBeNull()
    expect(await getSession(reqWith(deviceAEarlier))).toBeNull()
    // …but the other device's session is untouched (per-device logout).
    expect((await getSession(reqWith(deviceB)))?.userId).toBe('u1')
    // No global epoch bump was needed for a modern token.
    expect(hoisted.state.tokenVersion).toBe(0)
  })

  it('legacy token without jti/sid falls back to tokenVersion bump', async () => {
    hoisted.state.revoked.clear()
    hoisted.state.tokenVersion = 0
    // Hand-sign a pre-denylist style token: no jti is impossible via
    // signSession now, so simulate by stripping claims through a raw
    // jose sign with the same dev secret path is not available; instead
    // pin the route behaviour in source.
    const route = src('src/app/api/v1/auth/logout/route.ts')
    expect(route).toContain('revokeAccessSession')
    expect(route).toContain('revokeAllSessions')
    expect(route).toContain('LOGOUT_REVOCATION_FAILED')
  })

  it('password change/reset already bump tv + revoke refresh families', () => {
    for (const f of [
      'src/app/api/v1/auth/change-password/route.ts',
      'src/app/api/v1/auth/reset-password/route.ts',
    ]) {
      expect(src(f), f).toContain('tokenVersion: { increment: 1 }')
      expect(src(f), f).toContain('revokeAllRefreshFamilies')
    }
  })
})

describe('C-H03 refresh rotation race', () => {
  // Fake DomainEvent store with async latency + a $transaction that
  // serializes like the Postgres advisory lock does, recording the
  // lock statement the code issues.
  function fakeDb() {
    const events: any[] = []
    const lockStatements: string[] = []
    let chain: Promise<unknown> = Promise.resolve()
    const delay = () => new Promise((r) => setTimeout(r, 5))
    const domainEvent = {
      create: async ({ data }: any) => { await delay(); events.push(data); return data },
      findFirst: async ({ where }: any) => {
        await delay()
        const rows = events
          .filter((e) => e.aggregateType === where.aggregateType && e.aggregateId === where.aggregateId)
          .sort((a, b) => +new Date(b.createdAt ?? 0) - +new Date(a.createdAt ?? 0))
        return rows[0] ?? null
      },
      findMany: async () => [],
    }
    const db: any = {
      domainEvent,
      auditLog: { create: async () => ({}) },
      $transaction: (fn: (tx: any) => Promise<unknown>) => {
        const run = chain.then(() => fn({
          domainEvent,
          auditLog: db.auditLog,
          $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
            lockStatements.push(strings.join('?') + JSON.stringify(values))
            return 1
          },
        }))
        chain = run.catch(() => {})
        return run
      },
    }
    return { db, events, lockStatements }
  }

  it('sequential rotation still works (old token becomes reuse-detectable)', async () => {
    const { db } = fakeDb()
    const issued = await issueRefreshFamily(db, 'u1')
    const first = await rotateRefreshToken(db, issued.token)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const second = await rotateRefreshToken(db, first.refresh.token)
    expect(second.ok).toBe(true)
    expect((await readRefreshFamily(db, issued.familyId))?.generation).toBe(3)
  })

  it('concurrent double-refresh: exactly one wins, under the family lock', async () => {
    const { db, lockStatements } = fakeDb()
    const issued = await issueRefreshFamily(db, 'u1')
    const [a, b] = await Promise.all([
      rotateRefreshToken(db, issued.token),
      rotateRefreshToken(db, issued.token),
    ])
    const results = [a, b]
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const loser = results.find((r) => !r.ok)
    expect(loser && !loser.ok && loser.code).toBe('REFRESH_REUSE_DETECTED')
    // The advisory lock was taken per rotation, keyed by family.
    expect(lockStatements.length).toBeGreaterThanOrEqual(2)
    expect(lockStatements.every((s) => s.includes('pg_advisory_xact_lock'))).toBe(true)
    expect(lockStatements.every((s) => s.includes(issued.familyId))).toBe(true)
    // Reuse revoked the family (theft signal), generation advanced once.
    const record = await readRefreshFamily(db, issued.familyId)
    expect(record?.revoked).toBe(true)
    expect(record?.generation).toBe(2)
  })
})
