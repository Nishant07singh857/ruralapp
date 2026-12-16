// Security fix worker A (2026-12-16): auth + registration bypass negatives.
// Report §9 items 1 (doctor clinic mints verified pharmacy), 2
// (registration licence bypass), 13 (auth core holes). Pure decisions are
// tested directly; route-level invariants that need a DB are pinned by
// source assertions so a regression re-introducing the bypass fails here.
import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  evaluateLicenceApproval,
  evaluateLicenceSubmission,
  mergeLicenceEvidence,
} from '@/lib/registration-verify'
import {
  assistedScopeAllows,
  buildSessionClaims,
  isAssistedSession,
  revokeAllRefreshFamilies,
  type Identity,
} from '@/lib/universal-login'
import { evaluateEnrollmentStepUp } from '@/lib/session-stepup'

const src = (rel: string) => readFileSync(path.resolve(__dirname, '../..', rel), 'utf8')
const NOW = new Date('2026-12-16T00:00:00Z')
const FUTURE = '2028-01-01'
const DOC = 'https://storage.example/licence.pdf'

describe('item 2: licence gate — approval/submission fail closed', () => {
  it('rejects missing licence number', () => {
    const v = evaluateLicenceApproval({ licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC }, NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('LICENCE_NUMBER_REQUIRED')
  })
  it('rejects missing licence expiry', () => {
    const v = evaluateLicenceApproval({ licenceNumber: 'DL-1', licenceDocumentUrl: DOC }, NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('LICENCE_EXPIRY_REQUIRED')
  })
  it('rejects expired licence', () => {
    const v = evaluateLicenceApproval(
      { licenceNumber: 'DL-1', licenceExpiryDate: '2020-01-01', licenceDocumentUrl: DOC }, NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('LICENCE_EXPIRED')
  })
  it('rejects missing licence document', () => {
    const v = evaluateLicenceApproval({ licenceNumber: 'DL-1', licenceExpiryDate: FUTURE }, NOW)
    expect(v.ok).toBe(false)
    if (!v.ok) expect(v.code).toBe('LICENCE_DOCUMENT_REQUIRED')
  })
  it('rejects garbage expiry date', () => {
    expect(evaluateLicenceSubmission(
      { licenceNumber: 'DL-1', licenceExpiryDate: 'not-a-date', licenceDocumentUrl: DOC }, NOW).ok).toBe(false)
  })
  it('accepts complete evidence, incl. legacy number columns', () => {
    expect(evaluateLicenceApproval(
      { drugLicenseNumber: 'DL-9', licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC }, NOW).ok).toBe(true)
    expect(evaluateLicenceApproval(
      { registrationNumber: 'MC-9', licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC }, NOW).ok).toBe(true)
    expect(evaluateLicenceApproval(
      { licenseNumber: 'LAB-9', licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC }, NOW).ok).toBe(true)
  })
  it('admin-supplied evidence completes a stored record, but cannot erase it', () => {
    const merged = mergeLicenceEvidence(
      { licenceNumber: 'DL-1' },
      { licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC })
    expect(evaluateLicenceApproval(merged, NOW).ok).toBe(true)
    const notErased = mergeLicenceEvidence(
      { licenceNumber: 'DL-1', licenceExpiryDate: FUTURE, licenceDocumentUrl: DOC },
      { licenceNumber: '', licenceDocumentUrl: '' })
    expect(evaluateLicenceApproval(notErased, NOW).ok).toBe(true)
  })
})

describe('item 13: assisted token empty scope is NOT a full session', () => {
  it('assistedBy + empty scope may do nothing', () => {
    for (const [method, p] of [
      ['GET', '/api/v1/orders'],
      ['POST', '/api/v1/medicine-requests'],
      ['POST', '/api/v1/auth/switch-role'],
      ['GET', '/api/v1/auth/universal'],
    ] as const) {
      expect(assistedScopeAllows([], method, p, 'assistant-1')).toBe(false)
      expect(assistedScopeAllows(undefined, method, p, 'assistant-1')).toBe(false)
    }
  })
  it('assistedBy + unknown scope may do nothing', () => {
    expect(assistedScopeAllows(['FULL_ACCESS'], 'GET', '/api/v1/orders', 'a1')).toBe(false)
  })
  it('isAssistedSession is true on assistedBy alone', () => {
    expect(isAssistedSession({ assistedBy: 'a1', scope: [] })).toBe(true)
    expect(isAssistedSession({ assistedBy: 'a1' })).toBe(true)
    expect(isAssistedSession({ scope: [] })).toBe(false)
    expect(isAssistedSession(null)).toBe(false)
  })
  it('legit assisted scope still works; full own session unaffected', () => {
    expect(assistedScopeAllows(['VIEW_REQUESTS'], 'GET', '/api/v1/orders', 'a1')).toBe(true)
    expect(assistedScopeAllows(['VIEW_REQUESTS'], 'POST', '/api/v1/orders', 'a1')).toBe(false)
    expect(assistedScopeAllows(undefined, 'POST', '/api/v1/auth/switch-role')).toBe(true)
  })
})

describe('item 13: buildSessionClaims extra cannot override identity', () => {
  it('caller extra cannot mint another user/role/tv', () => {
    const identity = {
      user: { id: 'u1', name: 'A', email: 'a@x.in', tokenVersion: 3, mustChangePassword: true },
      roles: ['PATIENT'],
      patientId: 'p1',
    } as unknown as Identity
    const claims = buildSessionClaims(identity, 'PATIENT', {
      userId: 'victim', role: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'], tv: 0,
      mustChangePassword: false, patientId: 'p2', assistedBy: 'a1', scope: ['VIEW_REQUESTS'],
    } as never)
    expect(claims.userId).toBe('u1')
    expect(claims.role).toBe('PATIENT')
    expect(claims.roles).toEqual(['PATIENT'])
    expect(claims.tv).toBe(3)
    expect(claims.mustChangePassword).toBe(true)
    expect(claims.patientId).toBe('p1')
    // Legit extra claims survive.
    expect(claims.assistedBy).toBe('a1')
    expect(claims.scope).toEqual(['VIEW_REQUESTS'])
  })
})

describe('item 13: MFA/passkey enrollment requires step-up', () => {
  const nowSec = Math.floor(NOW.getTime() / 1000)
  it('admin session alone cannot enroll (hijacked-session persistence)', () => {
    const v = evaluateEnrollmentStepUp({
      role: 'ADMIN', hasPassword: true, passwordVerified: false, iat: nowSec, nowSec })
    expect(v.ok).toBe(false)
  })
  it('super-admin fresh session alone cannot enroll a passkey', () => {
    expect(evaluateEnrollmentStepUp({
      role: 'SUPER_ADMIN', hasPassword: false, passwordVerified: false, iat: nowSec, nowSec }).ok).toBe(false)
  })
  it('admin with password re-auth or fresh MFA can enroll', () => {
    expect(evaluateEnrollmentStepUp({
      role: 'ADMIN', hasPassword: true, passwordVerified: true, nowSec }).ok).toBe(true)
    expect(evaluateEnrollmentStepUp({
      role: 'ADMIN', hasPassword: true, passwordVerified: false, mfaAt: nowSec - 60, nowSec }).ok).toBe(true)
  })
  it('stale/future mfaAt does not count', () => {
    expect(evaluateEnrollmentStepUp({
      role: 'ADMIN', hasPassword: true, passwordVerified: false, mfaAt: nowSec - 3600, nowSec }).ok).toBe(false)
    expect(evaluateEnrollmentStepUp({
      role: 'ADMIN', hasPassword: true, passwordVerified: false, mfaAt: nowSec + 3600, nowSec }).ok).toBe(false)
  })
  it('non-admin with a password must re-authenticate', () => {
    expect(evaluateEnrollmentStepUp({
      role: 'PATIENT', hasPassword: true, passwordVerified: false, iat: nowSec, nowSec }).ok).toBe(false)
  })
  it('passwordless OTP account: just-logged-in or fresh PIN unlock may enroll, stale may not', () => {
    expect(evaluateEnrollmentStepUp({
      role: 'PATIENT', hasPassword: false, passwordVerified: false, iat: nowSec - 60, nowSec }).ok).toBe(true)
    expect(evaluateEnrollmentStepUp({
      role: 'PATIENT', hasPassword: false, passwordVerified: false, pinUnlockedAt: nowSec - 60, nowSec }).ok).toBe(true)
    expect(evaluateEnrollmentStepUp({
      role: 'PATIENT', hasPassword: false, passwordVerified: false, iat: nowSec - 86400, nowSec }).ok).toBe(false)
  })
})

describe('item 13: password reset revokes all refresh families', () => {
  it('revokes every live family of the user, leaves others/revoked alone', async () => {
    const events: any[] = [
      { aggregateId: 'fam1', actorId: 'u1', payload: JSON.stringify({ userId: 'u1', revoked: false }) },
      { aggregateId: 'fam2', actorId: 'u1', payload: JSON.stringify({ userId: 'u1', revoked: true }) },
      { aggregateId: 'fam3', actorId: 'u1', payload: JSON.stringify({ userId: 'u1', revoked: false }) },
    ]
    const created: any[] = []
    const db = {
      domainEvent: {
        findMany: async () => events.map((e) => ({ aggregateId: e.aggregateId })),
        findFirst: async ({ where }: any) => {
          const rows = [...events, ...created].filter((e) => e.aggregateId === where.aggregateId)
          return rows.length ? { payload: rows[rows.length - 1].payload } : null
        },
        create: async ({ data }: any) => { created.push(data); return data },
      },
    }
    const n = await revokeAllRefreshFamilies(db as never, 'u1')
    expect(n).toBe(2)
    expect(created.map((c) => c.aggregateId).sort()).toEqual(['fam1', 'fam3'])
    expect(created.every((c) => JSON.parse(c.payload).revoked === true)).toBe(true)
  })
})

describe('route invariants (source-pinned bypass regressions)', () => {
  it('item 1: doctor/clinic never mints APPROVED/verified/active pharmacy', () => {
    const s = src('src/app/api/v1/doctor/clinic/route.ts')
    expect(s).not.toContain("verificationStatus: 'APPROVED'")
    expect(s).not.toContain('isVerified: true')
    expect(s).not.toContain('active: true')
    expect(s).toContain("verificationStatus: 'PENDING'")
    expect(s).toContain('active: false')
    expect(s).toContain('$transaction')
    expect(s).toContain('withRateLimit')
  })
  it('item 2: register-lab + register-request collect licence evidence, login inactive', () => {
    const lab = src('src/app/api/v1/auth/register-lab/route.ts')
    expect(lab).toContain('evaluateLicenceSubmission')
    expect(lab).toContain('active: false')
    expect(lab).toContain('licenceDocumentUrl')
    const req = src('src/app/api/v1/auth/register-request/route.ts')
    expect(req).toContain('evaluateLicenceSubmission')
    expect(req).toContain('licenceExpiryDate')
    expect(req).toContain('licenceDocumentUrl')
    expect(req).toContain('failClosed: true')
  })
  it('item 2+13: admin registration approval has licence gate + MFA gate', () => {
    const s = src('src/app/api/v1/admin/registration-requests/route.ts')
    expect(s).toContain('adminMfaGate(session')
    expect(s).toContain('evaluateLicenceApproval')
  })
  it('item 13: lib/api has no DB-error auth skip (fail closed)', () => {
    const s = src('src/lib/api.ts')
    expect(s).not.toMatch(/tokenVersion\|mustChangePassword\|column\|does not exist/)
    expect(s).toContain('assistedScopeAllows(session.scope, req.method, pathname, session.assistedBy)')
  })
  it('item 13: enrollment routes are step-up gated', () => {
    expect(src('src/app/api/v1/auth/mfa/enroll/route.ts')).toContain('enrollmentStepUpGate')
    expect(src('src/app/api/v1/auth/webauthn/route.ts')).toContain('enrollmentStepUpGate')
    expect(src('src/app/api/v1/auth/unlock-webauthn/route.ts')).toContain('enrollmentStepUpGate')
  })
  it('item 13: reset routes revoke sessions; inactive gets no auto-login', () => {
    const reset = src('src/app/api/v1/auth/reset-password/route.ts')
    expect(reset).toContain('revokeAllRefreshFamilies')
    expect(reset).toContain('validateNewPassword')
    expect(reset).toContain('if (!user.active)')
    expect(reset).toContain('autoLogin: false')
    const otp = src('src/app/api/v1/auth/verify-otp/route.ts')
    expect(otp).toContain('revokeAllRefreshFamilies')
    expect(otp).toContain('tokenVersion = { increment: 1 }')
    expect(otp).toContain('validateNewPassword')
  })
})
