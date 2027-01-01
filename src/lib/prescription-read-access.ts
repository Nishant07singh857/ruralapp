// Least-privilege prescription read access (HIGH item 23).
//
// One decision used by BOTH the prescription record read and the private
// file signed-URL mint, so a treating doctor / dispensing pharmacy who may
// read the record can also read its document — and nobody else can:
//   - ADMIN / SUPER_ADMIN
//   - the patient who owns it
//   - the prescribing doctor
//   - a doctor/pharmacy holding the patient's active PRESCRIPTION_SHARE
//     consent (checked fresh per request; revocation is immediate)
//   - the pharmacy the prescription was routed to
//   - a pharmacy with a live (not cancelled/rejected) order linked to it
// Every granted non-owner read is access-logged (PrescriptionAccessLog +
// AuditLog). Denials return 404 at the route, never revealing existence.
import { db } from '@/lib/db'
import { checkConsent } from '@/lib/consent'

export interface PrescriptionAccessInput {
  role: string
  patientId?: string | null
  doctorId?: string | null
  pharmacyId?: string | null
  prescription: { patientId: string; doctorId?: string | null; pharmacyId?: string | null }
  consentAllowed?: boolean
  pharmacyHasLiveOrder?: boolean
}

export type PrescriptionAccessBasis =
  | 'ADMIN' | 'PATIENT_OWNER' | 'PRESCRIBING_DOCTOR' | 'CONSENT'
  | 'ROUTED_PHARMACY' | 'ORDER_PHARMACY' | 'PARCHI_FEED' | 'DENIED'

export function decidePrescriptionAccess(
  input: PrescriptionAccessInput,
): { allowed: boolean; basis: PrescriptionAccessBasis } {
  const { role, prescription: rx } = input
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return { allowed: true, basis: 'ADMIN' }
  if (role === 'PATIENT' || role === 'FAMILY_MEMBER') {
    return input.patientId && rx.patientId === input.patientId
      ? { allowed: true, basis: 'PATIENT_OWNER' }
      : { allowed: false, basis: 'DENIED' }
  }
  if (role === 'DOCTOR') {
    if (!input.doctorId) return { allowed: false, basis: 'DENIED' }
    if (rx.doctorId && rx.doctorId === input.doctorId) {
      return { allowed: true, basis: 'PRESCRIBING_DOCTOR' }
    }
    return input.consentAllowed
      ? { allowed: true, basis: 'CONSENT' }
      : { allowed: false, basis: 'DENIED' }
  }
  if (role === 'PHARMACIST' || role === 'PHARMACY_ADMIN') {
    if (!input.pharmacyId) return { allowed: false, basis: 'DENIED' }
    if (rx.pharmacyId && rx.pharmacyId === input.pharmacyId) {
      return { allowed: true, basis: 'ROUTED_PHARMACY' }
    }
    if (input.pharmacyHasLiveOrder) return { allowed: true, basis: 'ORDER_PHARMACY' }
    return input.consentAllowed
      ? { allowed: true, basis: 'CONSENT' }
      : { allowed: false, basis: 'DENIED' }
  }
  return { allowed: false, basis: 'DENIED' }
}

export interface SessionLike {
  userId: string
  role: string
  patientId?: string | null
  doctorId?: string | null
  pharmacyId?: string | null
}

export async function resolveActorIds(session: SessionLike) {
  const [patient, doctor, pharmacy] = await Promise.all([
    session.patientId ? null : db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }),
    session.doctorId ? null : db.doctor.findUnique({ where: { userId: session.userId }, select: { id: true } }),
    session.pharmacyId ? null : db.pharmacy.findUnique({ where: { userId: session.userId }, select: { id: true } }),
  ])
  return {
    patientId: session.patientId || patient?.id || null,
    doctorId: session.doctorId || doctor?.id || null,
    pharmacyId: session.pharmacyId || pharmacy?.id || null,
  }
}

const DEAD_ORDER_STATUSES = ['CANCELLED', 'REJECTED']

/** Full server-side check; fail-closed on lookup errors. */
export async function checkPrescriptionAccess(
  session: SessionLike,
  rx: { id: string; patientId: string; doctorId?: string | null; pharmacyId?: string | null },
): Promise<{ allowed: boolean; basis: PrescriptionAccessBasis }> {
  const ids = await resolveActorIds(session)
  let consentAllowed = false
  let pharmacyHasLiveOrder = false
  try {
    if (session.role === 'DOCTOR' && ids.doctorId && rx.doctorId !== ids.doctorId) {
      consentAllowed = (await checkConsent(rx.patientId, 'PRESCRIPTION_SHARE', {
        type: 'DOCTOR', id: ids.doctorId,
      })).allowed
    }
    if ((session.role === 'PHARMACIST' || session.role === 'PHARMACY_ADMIN') && ids.pharmacyId) {
      if (rx.pharmacyId !== ids.pharmacyId) {
        const [consent, order] = await Promise.all([
          checkConsent(rx.patientId, 'PRESCRIPTION_SHARE', { type: 'PHARMACY', id: ids.pharmacyId }),
          db.order.findFirst({
            where: {
              prescriptionId: rx.id,
              pharmacyId: ids.pharmacyId,
              status: { notIn: DEAD_ORDER_STATUSES },
            },
            select: { id: true },
          }),
        ])
        consentAllowed = consent.allowed
        pharmacyHasLiveOrder = !!order
      }
    }
  } catch {
    consentAllowed = false
    pharmacyHasLiveOrder = false
  }
  return decidePrescriptionAccess({
    role: session.role, ...ids, prescription: rx, consentAllowed, pharmacyHasLiveOrder,
  })
}

/** Access-log a granted read. Best-effort rows, never blocks the read. */
export async function logPrescriptionAccess(input: {
  prescriptionId: string
  actorId: string
  actorRole: string
  basis: PrescriptionAccessBasis
  action: 'READ' | 'FILE_READ'
  ipAddress?: string | null
}): Promise<void> {
  await Promise.allSettled([
    (db as any).prescriptionAccessLog.create({
      data: {
        prescriptionId: input.prescriptionId,
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        reason: input.basis,
        ipAddress: input.ipAddress || null,
      },
    }),
    db.auditLog.create({
      data: {
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action === 'FILE_READ' ? 'PRESCRIPTION_FILE_READ' : 'PRESCRIPTION_READ',
        resourceType: 'Prescription',
        resourceId: input.prescriptionId,
        metadata: JSON.stringify({ basis: input.basis }),
        ipAddress: input.ipAddress || null,
      },
    }),
  ])
}
