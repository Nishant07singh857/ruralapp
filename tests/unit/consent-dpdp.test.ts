import { describe, it, expect } from 'vitest'
import { evaluateConsent, type ConsentRow } from '@/lib/consent'
import { erasurePlan, grievanceSla, grievanceOfficer } from '@/lib/data-rights'

const row = (over: Partial<ConsentRow>): ConsentRow => ({
  id: 'c1', patientId: 'p1', granteeId: 'doc1', granteeType: 'DOCTOR',
  scope: 'PRESCRIPTIONS', status: 'ACTIVE', expiresAt: null, revokedAt: null, ...over,
})

describe('evaluateConsent (DPDP purpose gate)', () => {
  it('allows active matching grantee+scope', () => {
    expect(evaluateConsent([row({})], 'PRESCRIPTION_SHARE', { type: 'DOCTOR', id: 'doc1' }).allowed).toBe(true)
  })
  it('denies a different doctor', () => {
    expect(evaluateConsent([row({})], 'PRESCRIPTION_SHARE', { type: 'DOCTOR', id: 'doc2' }))
      .toMatchObject({ allowed: false, reason: 'CONSENT_MISSING' })
  })
  it('revocation wins immediately', () => {
    expect(evaluateConsent([row({ status: 'REVOKED', revokedAt: new Date() })],
      'PRESCRIPTION_SHARE', { type: 'DOCTOR', id: 'doc1' }))
      .toMatchObject({ allowed: false, reason: 'CONSENT_REVOKED' })
  })
  it('expired consent denies', () => {
    expect(evaluateConsent([row({ expiresAt: new Date(Date.now() - 1000) })],
      'PRESCRIPTION_SHARE', { type: 'DOCTOR', id: 'doc1' }))
      .toMatchObject({ allowed: false, reason: 'CONSENT_EXPIRED' })
  })
  it('ALL health-records consent does NOT imply AI processing', () => {
    expect(evaluateConsent([row({ scope: 'ALL' })], 'AI_PROCESSING').allowed).toBe(false)
    expect(evaluateConsent(
      [row({ scope: 'AI_PROCESSING', granteeType: 'AI_PROVIDER', granteeId: 'ai-provider' })],
      'AI_PROCESSING').allowed).toBe(true)
  })
  it('marketing requires PLATFORM/MARKETING, care consent is not marketing consent', () => {
    expect(evaluateConsent([row({ scope: 'ALL' })], 'MARKETING').allowed).toBe(false)
    expect(evaluateConsent(
      [row({ scope: 'MARKETING', granteeType: 'PLATFORM', granteeId: 'platform' })],
      'MARKETING').allowed).toBe(true)
  })
  it('lab scope does not open prescriptions', () => {
    expect(evaluateConsent([row({ scope: 'LAB_REPORTS' })],
      'PRESCRIPTION_SHARE', { type: 'DOCTOR', id: 'doc1' }).allowed).toBe(false)
    expect(evaluateConsent([row({ scope: 'LAB_REPORTS' })],
      'LAB_SHARE', { type: 'DOCTOR', id: 'doc1' }).allowed).toBe(true)
  })
})

describe('erasure plan / grievance SLA', () => {
  it('documents legal-retention exceptions', () => {
    const retained = erasurePlan().filter((s) => s.action === 'RETAIN_LEGAL').map((s) => s.target)
    expect(retained.join(' ')).toMatch(/Order/)
    expect(retained.join(' ')).toMatch(/AuditLog/)
  })
  it('grievance SLA is 72h ack / 30d resolve', () => {
    const t0 = new Date('2026-12-12T00:00:00Z')
    const sla = grievanceSla(t0)
    expect(sla.acknowledgeBy.toISOString()).toBe('2026-12-15T00:00:00.000Z')
    expect(sla.resolveBy.toISOString()).toBe('2027-01-11T00:00:00.000Z')
  })
  it('officer unconfigured is explicit, not faked', () => {
    expect(grievanceOfficer({} as NodeJS.ProcessEnv).configured).toBe(false)
    expect(grievanceOfficer({
      GRIEVANCE_OFFICER_NAME: 'A', GRIEVANCE_OFFICER_EMAIL: 'a@b.in',
    } as unknown as NodeJS.ProcessEnv).configured).toBe(true)
  })
})
