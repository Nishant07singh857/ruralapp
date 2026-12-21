// Owner order 2026-12-21 (backend hissa):
// 1. PIN + fingerprint/face unlock hatao (SUPER_ADMIN webauthn MFA barkarar).
// 2. Register sirf patient; partner homepage form -> pending -> admin
//    approve -> universal login role panel. ASHA bhi partner form me.
// 3. Rejected partner ko login par saaf rejected message (sahi password
//    ke baad hi; galat password = uniform Invalid credentials).
// Route handlers need a DB, so route invariants are source-pinned in the
// same style as p0-partner-login-gate / security-auth-registration; the
// pure transitions are unit-tested in registration-verify.test.ts.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const exists = (p: string) => existsSync(join(process.cwd(), p))

describe('PIN / biometric unlock removed, admin webauthn MFA stays', () => {
  it('pin + unlock-webauthn routes are gone (404 by absence)', () => {
    expect(exists('src/app/api/v1/auth/pin/route.ts')).toBe(false)
    expect(exists('src/app/api/v1/auth/unlock-webauthn/route.ts')).toBe(false)
  })

  it('SUPER_ADMIN webauthn MFA route + lib barkarar', () => {
    expect(exists('src/app/api/v1/auth/webauthn/route.ts')).toBe(true)
    expect(exists('src/lib/webauthn.ts')).toBe(true)
    expect(read('src/app/api/v1/auth/webauthn/route.ts')).toContain('enrollmentStepUpGate')
  })

  it('universal route advertises no unlock options', () => {
    const src = read('src/app/api/v1/auth/universal/route.ts')
    expect(src).not.toContain('webauthnAvailable')
    expect(src).not.toContain('pinSet')
    expect(src).not.toContain('readPinState')
    expect(src).not.toContain("from '@/lib/webauthn'")
  })

  it('pin lib code saaf: no PIN state/hash helpers left in universal-login', () => {
    const src = read('src/lib/universal-login.ts')
    for (const gone of ['hashPin', 'verifyPin', 'readPinState', 'writePinState',
      'isValidPinFormat', 'nextPinState', 'pinLocked', 'PIN_STATE', 'pinUnlockedAt']) {
      expect(src, gone).not.toContain(gone)
    }
    // refresh-family universal login barkarar hai
    expect(src).toContain('issueUniversalSession')
    expect(src).toContain('rotateRefreshToken')
  })
})

describe('ASHA partner registration request (pending)', () => {
  const src = read('src/app/api/v1/auth/register-request/route.ts')

  it('ASHA role enum + ROLE_MAP ASHA_WORKER', () => {
    expect(src).toContain("'DELIVERY', 'ASHA'")
    expect(src).toContain("ASHA: 'ASHA_WORKER'")
  })

  it('village zaroori, city fallback, na ho to badRequest', () => {
    expect(src).toContain('village: shortTextSchema.optional()')
    expect(src).toContain("(b.village || b.city || '')")
    expect(src).toContain("b.role === 'ASHA' && !village")
    expect(src).toContain("badRequest('Village is required for ASHA registration')")
  })

  it('licence nahi chahiye (delivery jaisa), profile pending active:false', () => {
    expect(src).toContain("b.role !== 'DELIVERY' && b.role !== 'ASHA'")
    expect(src).toContain('tx.ashaWorker.create')
    expect(src).toContain('village, active: false')
    // user bhi pending: active:false (admin approve se pehle login nahi)
    expect(src).toContain('active: false, isVerified: false')
  })
})

describe('admin registration-requests: ASHA list + approve/reject', () => {
  const src = read('src/app/api/v1/admin/registration-requests/route.ts')

  it('GET me asha list: inactive ASHA_WORKER + profile + village', () => {
    expect(src).toContain("role: 'ASHA_WORKER', active: false")
    expect(src).toContain('ashaWorker: { is: { active: false } }')
    expect(src).toContain('village: true')
    expect(src).toContain('village: u.ashaWorker?.village')
    expect(src).toContain('delivery, asha')
  })

  it('POST kind ASHA: atomic guard, approve par user+profile active, role grant, audit, MFA', () => {
    expect(src).toContain("'DELIVERY', 'ASHA'")
    expect(src).toContain("ASHA: 'ASHA_WORKER'")
    expect(src).toContain('evaluateAshaVerifyTransition')
    // atomic guard active:false (user row + AshaWorker profile dono)
    expect(src).toContain("where: { id: userId, role, active: false }, data: { active: approved }")
    expect(src).toContain('tx.ashaWorker.updateMany({ where: { userId, active: false }, data: { active: approved } })')
    // UserRole grant + audit + MFA gate barkarar
    expect(src).toContain('tx.userRole.upsert')
    expect(src).toContain("approved ? 'REGISTRATION_APPROVED' : 'REGISTRATION_REJECTED'")
    expect(src).toContain('adminMfaGate(session')
    // reject par reason zaroori
    expect(src).toContain("status === 'REJECTED' && !reason")
  })

  it('rejected delivery/ASHA dobara pending list / re-decide nahi hota', () => {
    expect(src).toContain("action: 'REGISTRATION_REJECTED', resourceType: { in: ['DELIVERY', 'ASHA'] }")
    expect(src).toContain('id: { notIn: rejectedIds }')
    expect(src).toContain('ALREADY_DECIDED')
  })
})

describe('login rejected message', () => {
  const src = read('src/app/api/v1/auth/login/route.ts')

  it('entity REJECTED (pharmacy/doctor/lab) + audit (delivery/ASHA) pehchan', () => {
    expect(src).toContain("entity?.verificationStatus === 'REJECTED'")
    expect(src).toContain("action: 'REGISTRATION_REJECTED'")
    expect(src).toContain("user.role === 'ASHA_WORKER' ? 'ASHA' : 'DELIVERY'")
    expect(src).toContain('inactiveLoginState(valid, rejected)')
  })

  it('rejected/pending sirf sahi password par; galat = uniform Invalid credentials', () => {
    // audit/entity check valid-password block ke andar hai
    expect(src.indexOf('if (valid) {')).toBeLessThan(src.indexOf("action: 'REGISTRATION_REJECTED'"))
    expect(src).toContain("return unauthorized('Invalid credentials')")
  })
})

describe('patient register sirf patient (role injection nahi)', () => {
  const src = read('src/app/api/v1/auth/route.ts')

  it('schema me role field nahi, role PATIENT hardcoded', () => {
    const schemaBlock = src.slice(
      src.indexOf('registerHandlerBodySchema'),
      src.indexOf('export const runtime'),
    )
    expect(schemaBlock).not.toMatch(/\brole\s*:/)
    expect(src).toContain("role: 'PATIENT'")
    expect(src).not.toContain('body.role')
  })
})
