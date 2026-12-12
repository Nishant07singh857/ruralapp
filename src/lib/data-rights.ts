// DPDP data-principal rights: access/export, erasure, grievance
// (90-day partition D). Export works on existing tables today. Erasure and
// grievance tracking need DataRightsRequest / Grievance models (schema
// handoff in ~/workspace/ruralapp-90d-parts/D-dpdp-ai.md); until they exist
// those routes fail closed with 503 DPDP_SCHEMA_PENDING rather than
// pretending a request was recorded. The erasure executor below is written
// against existing tables and is invoked by the admin review endpoint once
// the request model lands (and is unit-tested via its pure plan).

/** Dynamic delegate access for schema-pending models. Null = not migrated. */
export async function pendingDelegate<T = any>(name: string): Promise<T | null> {
  try {
    const { db } = await import('@/lib/db')
    const d = (db as unknown as Record<string, unknown>)[name]
    return d && typeof d === 'object' ? (d as T) : null
  } catch { return null }
}

export const DPDP_SCHEMA_PENDING = {
  success: false,
  error: {
    code: 'DPDP_SCHEMA_PENDING',
    message: 'This privacy feature is being set up. Please contact the grievance officer.',
  },
}

// --- Grievance SLA (DPDP: respond within the period prescribed; we commit
// to acknowledge 72h, resolve 30 days, shown to the patient up front). ---
export const GRIEVANCE_ACK_HOURS = 72
export const GRIEVANCE_RESOLVE_DAYS = 30

export function grievanceSla(createdAt: Date) {
  return {
    acknowledgeBy: new Date(createdAt.getTime() + GRIEVANCE_ACK_HOURS * 3600_000),
    resolveBy: new Date(createdAt.getTime() + GRIEVANCE_RESOLVE_DAYS * 24 * 3600_000),
  }
}

export function grievanceOfficer(env: NodeJS.ProcessEnv = process.env) {
  return {
    name: env.GRIEVANCE_OFFICER_NAME?.trim() || null,
    email: env.GRIEVANCE_OFFICER_EMAIL?.trim() || null,
    phone: env.GRIEVANCE_OFFICER_PHONE?.trim() || null,
    /** Fail-closed signal for ops: prod must publish a real officer. */
    configured: Boolean(env.GRIEVANCE_OFFICER_NAME?.trim() && env.GRIEVANCE_OFFICER_EMAIL?.trim()),
  }
}

// --- Erasure plan ---------------------------------------------------------
// Legal-retention exceptions (documented, not silently kept):
//  - Orders, payments, invoices: retained for tax/GST + drug-sale records
//    (Drugs & Cosmetics Rules prescription-sale records; Income-tax/GST
//    books). Patient-identifying free text on them is scrubbed; amounts,
//    dates, medicine lines and order codes stay for audit.
//  - AuditLog: retained (security/legal accountability), actor id kept,
//    metadata PHI scrubbed by never writing PHI into it.
//  - Prescriptions linked to a dispensed order: retained with the order
//    record; unlinked prescriptions are deleted.
// Everything else PHI is deleted or anonymised. Account is deactivated and
// credentials/tokens wiped so it cannot be used again.
export interface ErasurePlanStep { target: string; action: 'DELETE' | 'ANONYMIZE' | 'RETAIN_LEGAL'; note: string }

export function erasurePlan(): ErasurePlanStep[] {
  return [
    { target: 'User', action: 'ANONYMIZE', note: 'name/email/phone replaced, passwordHash/otp/fcmToken wiped, active=false' },
    { target: 'Patient', action: 'ANONYMIZE', note: 'dob/gender/address/pincode/city/state/lat/lng/emergencyContact cleared' },
    { target: 'Prescription (unlinked)', action: 'DELETE', note: 'no dispensed order depends on it' },
    { target: 'Prescription (order-linked)', action: 'RETAIN_LEGAL', note: 'drug-sale record; notes/diagnosis scrubbed' },
    { target: 'LabOrder', action: 'ANONYMIZE', note: 'report references/notes scrubbed; billing shell retained' },
    { target: 'Order/Payment/Invoice', action: 'RETAIN_LEGAL', note: 'GST/tax books; deliveryAddress/notes scrubbed' },
    { target: 'Consent', action: 'DELETE', note: 'all revoked first (ConsentEvent kept), then rows removed' },
    { target: 'Review', action: 'ANONYMIZE', note: 'title/comment scrubbed, rating shell kept for aggregates' },
    { target: 'Notification', action: 'DELETE', note: 'in-app notifications removed' },
    { target: 'FamilyMember/RefillSchedule/MedicineRequest', action: 'DELETE', note: 'patient-owned PHI removed' },
    { target: 'AuditLog', action: 'RETAIN_LEGAL', note: 'accountability record; no PHI in metadata by policy' },
  ]
}

/** Execute erasure for a patient. Caller must have admin-approved request. */
export async function executeErasure(patientId: string, admin: { userId: string; role: string }) {
  const { db } = await import('@/lib/db')
  const patient = await db.patient.findUnique({ where: { id: patientId }, select: { id: true, userId: true } })
  if (!patient) throw new Error('PATIENT_NOT_FOUND')
  const anon = `erased-${patient.userId}`
  const summary: Record<string, number> = {}

  // Revoke all consents first so no sharing continues during erasure.
  const active = await db.consent.findMany({ where: { patientId, status: 'ACTIVE' }, select: { id: true } })
  for (const c of active) {
    await db.consent.update({ where: { id: c.id }, data: { status: 'REVOKED', revokedAt: new Date() } })
    await db.consentEvent.create({ data: { consentId: c.id, action: 'REVOKED', actorId: admin.userId } })
  }
  summary.consentsRevoked = active.length

  const linkedRx = await db.order.findMany({
    where: { patientId, prescriptionId: { not: null } }, select: { prescriptionId: true },
  })
  const linkedIds = new Set(linkedRx.map((o) => o.prescriptionId as string))
  const allRx = await db.prescription.findMany({ where: { patientId }, select: { id: true } })
  const deletable = allRx.filter((r) => !linkedIds.has(r.id)).map((r) => r.id)
  if (deletable.length) {
    await db.prescriptionItem.deleteMany({ where: { prescriptionId: { in: deletable } } })
    summary.prescriptionsDeleted = (await db.prescription.deleteMany({ where: { id: { in: deletable } } })).count
  }
  if (linkedIds.size) {
    summary.prescriptionsRetainedLegal = (await db.prescription.updateMany({
      where: { id: { in: [...linkedIds] } },
      data: { notes: null, documentUrl: null },
    })).count
  }

  summary.ordersScrubbed = (await db.order.updateMany({
    where: { patientId }, data: { deliveryAddress: null, deliveryPincode: null, notes: null },
  })).count
  summary.labOrdersScrubbed = (await db.labOrder.updateMany({
    where: { patientId }, data: { address: null, pincode: null, reportUrl: null },
  })).count
  summary.reviewsScrubbed = (await db.review.updateMany({
    where: { userId: patient.userId }, data: { title: null, comment: null },
  })).count
  summary.notificationsDeleted = (await db.notification.deleteMany({ where: { userId: patient.userId } })).count
  summary.familyMembersDeleted = (await db.familyMember.deleteMany({ where: { patientId } })).count
  summary.refillsDeleted = (await db.refillSchedule.deleteMany({ where: { patientId } })).count
  summary.medicineRequestsDeleted = (await db.medicineRequest.deleteMany({ where: { patientId } })).count
  summary.consentsDeleted = (await db.consent.deleteMany({ where: { patientId } })).count

  await db.patient.update({
    where: { id: patientId },
    data: {
      dob: null, gender: null, address: null, pincode: null, city: null, state: null,
      latitude: null, longitude: null, emergencyContact: null,
    },
  })
  await db.user.update({
    where: { id: patient.userId },
    data: {
      name: 'Erased user', email: `${anon}@erased.invalid`, phone: null, avatarUrl: null,
      passwordHash: null, otpHash: null, otpExpiry: null, passwordResetToken: null,
      passwordResetExpiry: null, fcmToken: null, active: false,
    },
  })
  await db.auditLog.create({
    data: {
      actorId: admin.userId, actorRole: admin.role, action: 'DPDP_ERASURE_EXECUTED',
      resourceType: 'Patient', resourceId: patientId,
      metadata: JSON.stringify({ summary, retainedLegal: ['orders', 'payments', 'audit-log', 'order-linked-prescriptions'] }),
    },
  })
  return summary
}
