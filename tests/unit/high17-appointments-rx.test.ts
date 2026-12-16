import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { evaluateConsent, prescriptionShareScope, type ConsentRow } from '@/lib/consent'
import {
  hasDoctorPatientRelationship,
  sanitizePrescriptionCreate,
} from '@/lib/prescription-access'
import { toPaise } from '@/lib/money'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

const consent = (over: Partial<ConsentRow>): ConsentRow => ({
  id: 'c1', patientId: 'p1', granteeId: 'doc1', granteeType: 'DOCTOR',
  scope: prescriptionShareScope('rx1'), status: 'ACTIVE',
  expiresAt: null, revokedAt: null, ...over,
})

describe('HIGH17 Rx share scope: single prescription, least privilege', () => {
  it('share scope opens only that prescription for that grantee', () => {
    const rows = [consent({})]
    expect(evaluateConsent(rows, 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc1', resourceId: 'rx1' }).allowed).toBe(true)
    // Same doctor, different prescription: denied (no whole-history leak).
    expect(evaluateConsent(rows, 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc1', resourceId: 'rx2' }).allowed).toBe(false)
    // Different grantee: denied.
    expect(evaluateConsent(rows, 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc2', resourceId: 'rx1' }).allowed).toBe(false)
    // Category-level check without resourceId: narrow share never widens.
    expect(evaluateConsent(rows, 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc1' }).allowed).toBe(false)
  })

  it('patient-granted category consent still works; revocation denies', () => {
    expect(evaluateConsent([consent({ scope: 'PRESCRIPTIONS' })], 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc1', resourceId: 'rx9' }).allowed).toBe(true)
    expect(evaluateConsent(
      [consent({ status: 'REVOKED', revokedAt: new Date() })], 'PRESCRIPTION_SHARE',
      { type: 'DOCTOR', id: 'doc1', resourceId: 'rx1' }).allowed).toBe(false)
  })

  it('share endpoint stores the narrow scope, doctor/pharmacy only', () => {
    const src = read('src/app/api/v1/prescriptions/[id]/share/route.ts')
    expect(src).toContain('prescriptionShareScope(rx.id)')
    expect(src).not.toContain("scope: 'PRESCRIPTIONS'")
    expect(src).toContain("z.enum(['DOCTOR', 'PHARMACY'])")
  })
})

describe('HIGH17 doctor Rx only for own patients', () => {
  const base = { doctorId: 'doc1', appointments: [], consents: [], priorPrescriptionCount: 0 }
  it('no relationship => no prescription', () => {
    expect(hasDoctorPatientRelationship(base)).toBe(false)
    expect(hasDoctorPatientRelationship({
      ...base,
      appointments: [{ doctorId: 'doc2', status: 'COMPLETED' }],
    })).toBe(false)
    expect(hasDoctorPatientRelationship({
      ...base,
      appointments: [{ doctorId: 'doc1', status: 'CANCELLED' }],
    })).toBe(false)
  })
  it('appointment, consent, or prior Rx each establish relationship', () => {
    expect(hasDoctorPatientRelationship({
      ...base, appointments: [{ doctorId: 'doc1', status: 'SCHEDULED' }],
    })).toBe(true)
    expect(hasDoctorPatientRelationship({
      ...base,
      consents: [{
        granteeId: 'doc1', granteeType: 'DOCTOR', scope: 'CONSULT',
        status: 'ACTIVE', expiresAt: null, revokedAt: null,
      }],
    })).toBe(true)
    expect(hasDoctorPatientRelationship({ ...base, priorPrescriptionCount: 1 })).toBe(true)
  })
  it('revoked/expired consent is not a relationship', () => {
    const row = {
      granteeId: 'doc1', granteeType: 'DOCTOR', scope: 'CONSULT',
      status: 'ACTIVE', expiresAt: null, revokedAt: null,
    }
    expect(hasDoctorPatientRelationship({
      ...base, consents: [{ ...row, status: 'REVOKED', revokedAt: new Date() }],
    })).toBe(false)
    expect(hasDoctorPatientRelationship({
      ...base, consents: [{ ...row, expiresAt: new Date(Date.now() - 1000) }],
    })).toBe(false)
  })
})

describe('HIGH17 patient cannot set discount/routedPharmacy/doctorName', () => {
  const body = {
    bodyDoctorName: 'Dr Fake', bodyRoutedPharmacyId: 'ph1',
    bodyDiscountAmountPaise: 50000, bodyDiscountAmountRupees: 500, toPaise,
  }
  it('patient fields are stripped', () => {
    expect(sanitizePrescriptionCreate({ role: 'PATIENT', ...body }))
      .toEqual({ doctorName: null, routedPharmacyId: null, discountAmountPaise: 0n })
  })
  it('doctor name is server-derived and discount stripped', () => {
    expect(sanitizePrescriptionCreate({
      role: 'DOCTOR', ...body, serverDoctorName: 'Dr Real',
    })).toEqual({ doctorName: 'Dr Real', routedPharmacyId: 'ph1', discountAmountPaise: 0n })
  })
  it('route enforces licence + relationship before VERIFIED', () => {
    const src = read('src/app/api/v1/prescriptions/route.ts')
    expect(src).toContain('licenceBlockReason(doctor')
    expect(src).toContain('hasDoctorPatientRelationship')
    expect(src).toContain("verificationStatus: isDoctorIssued ? 'VERIFIED' : 'PENDING'")
    expect(src).toContain('ownerDoctorId !== doctorId')
  })
})

describe('HIGH17 appointment atomic slot claim + consult consent', () => {
  it('booking is transactional with a per-doctor advisory lock', () => {
    const src = read('src/app/api/v1/appointments/route.ts')
    expect(src).toContain('db.$transaction')
    expect(src).toContain('pg_advisory_xact_lock')
    expect(src).toContain('appointment-slot:${doctorId}')
    // Conflict check runs on the transaction client, after the lock.
    expect(src.indexOf('pg_advisory_xact_lock'))
      .toBeLessThan(src.indexOf('tx.appointment.findFirst'))
    const migration = read(
      'prisma/migrations/20261216130000_high_appointment_slot/migration.sql')
    expect(migration).toContain('CREATE UNIQUE INDEX')
    expect(migration).toContain("WHERE \"status\" IN ('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS')")
  })

  it('doctor message/join/Rx require patient consent (both roles)', () => {
    const src = read('src/app/api/v1/appointments/[id]/consult/route.ts')
    expect(src).not.toContain("role === 'PATIENT' && !(await consentState")
    // message + join + issue-prescription gates
    expect(src.match(/if \(!\(await consentState\(appointment\)\)\)/g)?.length).toBe(3)
    expect(src).toContain('licenceBlockReason(appointment.doctor')
  })
})
