import { describe, expect, it } from 'vitest'
import {
  canSwitchToRole, forgetLastRole, recallLastRole, rememberLastRole, resolveLanding,
  type KeyValueStorage,
} from '@/lib/role-home'
import {
  assistedScopeAllows, evaluateFamilyProfileAccess, evaluateRefresh, googleLinkDecision,
  isValidPinFormat, nextPinState, pinLocked, rotatedRefreshRecord, sha256Hex,
  type RefreshRecord,
} from '@/lib/universal-login'

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>()
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v) },
    removeItem: (k) => { map.delete(k) },
  }
}

describe('role-home landing (role ke according khule)', () => {
  it.each([
    ['PATIENT', '/app', 'home'],
    ['FAMILY_MEMBER', '/app', 'home'],
    ['PHARMACY_ADMIN', '/pharmacy/requests', 'ph-requests'],
    ['PHARMACIST', '/pharmacy/requests', 'ph-requests'],
    ['ASHA_WORKER', '/pharmacy/assisted', 'ph-assisted'],
    ['DOCTOR', '/doctor/appointments', 'doc-appointments'],
    ['LAB_ADMIN', '/lab/orders', 'lab-orders'],
    ['DELIVERY_PARTNER', '/delivery', 'del-dashboard'],
    ['ADMIN', '/admin', 'admin-dashboard'],
    ['SUPER_ADMIN', '/admin', 'admin-dashboard'],
  ])('%s lands at %s (%s)', (role, path, view) => {
    const landing = resolveLanding({ roles: [role], primaryRole: role })
    expect(landing.path).toBe(path)
    expect(landing.view).toBe(view)
    expect(landing.role).toBe(role)
  })

  it('multi-role: last-used role is remembered over primary', () => {
    const landing = resolveLanding({
      roles: ['PATIENT', 'DOCTOR'],
      primaryRole: 'PATIENT',
      lastRole: 'DOCTOR',
    })
    expect(landing.role).toBe('DOCTOR')
    expect(landing.path).toBe('/doctor/appointments')
    expect(landing.remembered).toBe(true)
  })

  it('server active role beats last-used', () => {
    const landing = resolveLanding({
      roles: ['PATIENT', 'PHARMACY_ADMIN'],
      primaryRole: 'PATIENT',
      lastRole: 'PATIENT',
      activeRole: 'PHARMACY_ADMIN',
    })
    expect(landing.role).toBe('PHARMACY_ADMIN')
  })

  it('revoked remembered role is ignored, never landed in', () => {
    const landing = resolveLanding({
      roles: ['PATIENT'],
      primaryRole: 'PATIENT',
      lastRole: 'ADMIN',
      activeRole: 'SUPER_ADMIN',
    })
    expect(landing.role).toBe('PATIENT')
    expect(landing.path).toBe('/app')
  })

  it('unknown/empty roles fall back to patient home', () => {
    expect(resolveLanding({ roles: [] }).role).toBe('PATIENT')
    expect(resolveLanding({ roles: ['HACKER'] }).role).toBe('PATIENT')
  })

  it('last-role persistence is per user (shared family phone)', () => {
    const storage = memoryStorage()
    rememberLastRole('user-1', 'DOCTOR', storage)
    rememberLastRole('user-2', 'PATIENT', storage)
    expect(recallLastRole('user-1', storage)).toBe('DOCTOR')
    expect(recallLastRole('user-2', storage)).toBe('PATIENT')
    expect(recallLastRole('user-3', storage)).toBeNull()
    rememberLastRole('user-1', 'NOT_A_ROLE', storage)
    expect(recallLastRole('user-1', storage)).toBe('DOCTOR')
    forgetLastRole('user-1', storage)
    expect(recallLastRole('user-1', storage)).toBeNull()
  })
})

describe('role switch authorization', () => {
  it('allows only roles the identity actually holds', () => {
    expect(canSwitchToRole(['PATIENT', 'DOCTOR'], 'DOCTOR')).toEqual({ ok: true, role: 'DOCTOR' })
    expect(canSwitchToRole(['PATIENT'], 'ADMIN')).toEqual({ ok: false, code: 'ROLE_NOT_HELD' })
    expect(canSwitchToRole(['PATIENT'], 'SUPER_ADMIN').ok).toBe(false)
  })

  it('rejects unknown / non-string targets', () => {
    expect(canSwitchToRole(['PATIENT'], 'HACKER')).toEqual({ ok: false, code: 'UNKNOWN_ROLE' })
    expect(canSwitchToRole(['PATIENT'], null).ok).toBe(false)
    expect(canSwitchToRole(['PATIENT'], { role: 'ADMIN' }).ok).toBe(false)
  })
})

describe('family profile consent', () => {
  const member = { id: 'fm-1', patientId: 'pat-1', relationship: 'Father' }
  const consent = {
    granteeId: 'fm-1', granteeType: 'FAMILY_MEMBER', scope: 'ALL',
    status: 'ACTIVE', expiresAt: null, revokedAt: null,
  }

  it('self profile always opens', () => {
    expect(evaluateFamilyProfileAccess({
      member: { ...member, relationship: 'Self' }, ownPatientId: 'pat-1', consents: [],
    })).toEqual({ ok: true, via: 'self' })
  })

  it('other member needs active consent', () => {
    expect(evaluateFamilyProfileAccess({ member, ownPatientId: 'pat-1', consents: [] }))
      .toEqual({ ok: false, code: 'FAMILY_CONSENT_REQUIRED' })
    expect(evaluateFamilyProfileAccess({ member, ownPatientId: 'pat-1', consents: [consent] }))
      .toEqual({ ok: true, via: 'consent' })
  })

  it('revoked/expired/wrong-scope consent does not open the profile', () => {
    const now = new Date('2026-12-12T00:00:00Z')
    for (const bad of [
      { ...consent, status: 'REVOKED', revokedAt: now },
      { ...consent, expiresAt: new Date('2026-01-01T00:00:00Z') },
      { ...consent, scope: 'PRESCRIPTIONS' },
      { ...consent, granteeId: 'fm-other' },
    ]) {
      expect(evaluateFamilyProfileAccess({ member, ownPatientId: 'pat-1', consents: [bad], now }).ok).toBe(false)
    }
  })

  it('a member of another patient is never switchable', () => {
    expect(evaluateFamilyProfileAccess({ member, ownPatientId: 'pat-2', consents: [consent] }))
      .toEqual({ ok: false, code: 'FAMILY_PROFILE_NOT_OWNED' })
  })
})

describe('PIN unlock lockout', () => {
  it('rejects weak PIN formats', () => {
    for (const weak of ['1234', '1111', '4321', '12', '1234567', 'abcd', 1234, null]) {
      expect(isValidPinFormat(weak)).toBe(false)
    }
    for (const good of ['2580', '135790', '9042']) expect(isValidPinFormat(good)).toBe(true)
  })

  it('5 failures lock for 15 minutes; success resets', () => {
    const now = new Date('2026-12-12T10:00:00Z')
    let state: { pinHash: string | null; failures: number; lockedUntil: string | null } = { pinHash: 'hash', failures: 0, lockedUntil: null }
    for (let i = 0; i < 4; i++) state = nextPinState(state, false, now)
    expect(pinLocked(state, now)).toBe(false)
    state = nextPinState(state, false, now)
    expect(pinLocked(state, now)).toBe(true)
    expect(pinLocked(state, new Date(now.getTime() + 16 * 60 * 1000))).toBe(false)
    expect(nextPinState(state, true, now)).toEqual({ pinHash: 'hash', failures: 0, lockedUntil: null })
  })
})

describe('assisted login scope', () => {
  const scope = ['ORDER_MEDICINE', 'BOOK_APPOINTMENT', 'VIEW_REQUESTS']

  it('allows only the consented actions', () => {
    expect(assistedScopeAllows(scope, 'POST', '/api/v1/medicine-requests')).toBe(true)
    expect(assistedScopeAllows(scope, 'POST', '/api/v1/appointments')).toBe(true)
    expect(assistedScopeAllows(scope, 'GET', '/api/v1/orders')).toBe(true)
  })

  it('assistant cannot act beyond scope', () => {
    for (const [method, path] of [
      ['POST', '/api/v1/auth/switch-role'],
      ['POST', '/api/v1/auth/pin'],
      ['POST', '/api/v1/auth/family-switch'],
      ['GET', '/api/v1/privacy/export'],
      ['GET', '/api/v1/prescriptions'],
      ['POST', '/api/v1/admin/users'],
      ['DELETE', '/api/v1/medicine-requests/123'],
      ['POST', '/api/v1/payments'],
    ] as const) {
      expect(assistedScopeAllows(scope, method, path)).toBe(false)
    }
  })

  it('narrower granted scope is honoured; full sessions are unaffected', () => {
    expect(assistedScopeAllows(['VIEW_REQUESTS'], 'POST', '/api/v1/medicine-requests')).toBe(false)
    expect(assistedScopeAllows(undefined, 'POST', '/api/v1/auth/switch-role')).toBe(true)
    expect(assistedScopeAllows([], 'GET', '/api/v1/anything')).toBe(true)
  })
})

describe('refresh rotation + reuse detection', () => {
  const now = new Date('2026-12-12T10:00:00Z')
  const record: RefreshRecord = {
    userId: 'u1',
    tokenHash: sha256Hex('secret-1'),
    generation: 1,
    expiresAt: new Date(now.getTime() + 90 * 24 * 3600 * 1000).toISOString(),
    revoked: false,
    usedHashes: [],
  }

  it('current token passes, rotation makes the old one reuse-detectable', () => {
    expect(evaluateRefresh(record, sha256Hex('secret-1'), now)).toEqual({ ok: true })
    const rotated = rotatedRefreshRecord(record, sha256Hex('secret-2'), now)
    expect(rotated.generation).toBe(2)
    expect(evaluateRefresh(rotated, sha256Hex('secret-2'), now)).toEqual({ ok: true })
    expect(evaluateRefresh(rotated, sha256Hex('secret-1'), now))
      .toEqual({ ok: false, code: 'REFRESH_REUSE_DETECTED' })
  })

  it('expired, revoked and unknown tokens fail closed', () => {
    expect(evaluateRefresh({ ...record, revoked: true }, sha256Hex('secret-1'), now).ok).toBe(false)
    expect(evaluateRefresh(record, sha256Hex('secret-1'), new Date(now.getTime() + 91 * 24 * 3600 * 1000)))
      .toEqual({ ok: false, code: 'REFRESH_EXPIRED' })
    expect(evaluateRefresh(record, sha256Hex('wrong'), now)).toEqual({ ok: false, code: 'REFRESH_INVALID' })
    expect(evaluateRefresh(null, sha256Hex('secret-1'), now).ok).toBe(false)
  })
})

describe('Google secondary login linking', () => {
  const profile = { sub: 'google-sub-1', email: 'a@example.com', emailVerified: true }
  const user = { id: 'u1', isVerified: true, phone: '9876543210' }

  it('links then logs in a verified account; bound sub must match', () => {
    expect(googleLinkDecision({ profile, existingUser: user, boundSub: null }))
      .toEqual({ ok: true, action: 'link-and-login' })
    expect(googleLinkDecision({ profile, existingUser: user, boundSub: 'google-sub-1' }))
      .toEqual({ ok: true, action: 'login' })
    expect(googleLinkDecision({ profile, existingUser: user, boundSub: 'someone-else' }))
      .toEqual({ ok: false, code: 'GOOGLE_SUBJECT_MISMATCH' })
  })

  it('no takeover: unknown/unverified accounts must OTP first', () => {
    expect(googleLinkDecision({ profile, existingUser: null, boundSub: null }))
      .toEqual({ ok: false, code: 'GOOGLE_OTP_FIRST' })
    expect(googleLinkDecision({ profile, existingUser: { ...user, isVerified: false }, boundSub: null }).ok)
      .toBe(false)
    expect(googleLinkDecision({
      profile: { ...profile, emailVerified: false }, existingUser: user, boundSub: null,
    })).toEqual({ ok: false, code: 'GOOGLE_EMAIL_UNVERIFIED' })
  })
})
