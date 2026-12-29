// DPDP data-principal rights: access/export, erasure, grievance
// (report §9 item 14). DataRightsRequest / Grievance / AiReviewItem models
// exist in prisma/schema.prisma; pendingDelegate remains as a fail-closed
// guard for a stale generated client (503, never a faked record).
//
// Erasure executes in ONE database transaction across owned data
// (anonymise/delete per erasurePlan(), legal-retention shells scrubbed),
// revokes all sessions (tokenVersion increment + device/MFA wipe), and —
// when invoked for a tracked request — claims and completes that request
// inside the same transaction, so a failure rolls everything back and a
// COMPLETED request can never be re-approved or re-executed. The one
// private-storage OBJECTS (prescription/lab/insurance files, delivery
// proof photos) cannot be deleted from inside the DB transaction, so
// one DomainEvent outbox row per object is enqueued IN THE SAME
// transaction (src/lib/storage-purge.ts) and drained by the
// /system/storage-purge cron worker with retry/backoff + audit.
// storagePurgePending is that queue depth — it drains to zero, and
// failures stay queued and visible, never hidden.

import { randomUUID } from 'crypto'
import {
  enqueueStoragePurges, parseStorageRef, type StoragePurgeTarget,
} from '@/lib/storage-purge'
import { evaluateLegalHold, LEGAL_HOLD_PLACED, LEGAL_HOLD_RELEASED } from '@/lib/admin-sensitive-action'
import { PUBLISHED_LEGAL_DETAILS } from './legal-entity'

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
  // Single config source (src/lib/legal-entity.ts): the published
  // NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_* values are the same officer;
  // GRIEVANCE_OFFICER_* stays as a server-only override.
  const name = env.GRIEVANCE_OFFICER_NAME?.trim() || env.NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME?.trim() || PUBLISHED_LEGAL_DETAILS.grievanceOfficerName
  const email = env.GRIEVANCE_OFFICER_EMAIL?.trim() || env.NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_EMAIL?.trim() || PUBLISHED_LEGAL_DETAILS.grievanceOfficerEmail
  const phone = env.GRIEVANCE_OFFICER_PHONE?.trim() || env.NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_PHONE?.trim() || PUBLISHED_LEGAL_DETAILS.grievanceOfficerPhone
  return {
    name,
    email,
    phone,
    /** Fail-closed signal for ops: prod must publish a real officer. */
    configured: Boolean(name && email),
  }
}

// --- Admin privacy queue state machines ------------------------------------
// Enforced server-side on every transition (admin/privacy route). Terminal
// states have no outgoing transitions: COMPLETED -> APPROVED -> EXECUTE
// (re-erasure) and RESOLVED -> ACKNOWLEDGED style rewrites are impossible.

export type PrivacyQueueKind = 'erasure' | 'grievance' | 'ai-review'

export const PRIVACY_TRANSITIONS: Record<PrivacyQueueKind, Record<string, string[]>> = {
  erasure: {
    PENDING: ['UNDER_REVIEW', 'APPROVED', 'REJECTED'],
    UNDER_REVIEW: ['APPROVED', 'REJECTED'],
    // EXECUTE is only valid from APPROVED; UNDER_REVIEW revokes approval.
    APPROVED: ['EXECUTE', 'UNDER_REVIEW', 'REJECTED'],
    EXECUTING: [],
    COMPLETED: [],
    REJECTED: [],
  },
  grievance: {
    OPEN: ['ACKNOWLEDGED', 'IN_PROGRESS'],
    ACKNOWLEDGED: ['IN_PROGRESS', 'RESOLVED'],
    IN_PROGRESS: ['RESOLVED'],
    RESOLVED: ['CLOSED'],
    CLOSED: [],
  },
  'ai-review': {
    PENDING: ['ACCEPTED', 'CORRECTED', 'DISMISSED'],
    ACCEPTED: [],
    CORRECTED: [],
    DISMISSED: [],
  },
}

export function canPrivacyTransition(kind: PrivacyQueueKind, from: string, action: string): boolean {
  return (PRIVACY_TRANSITIONS[kind][from] ?? []).includes(action)
}

export function isTerminalPrivacyStatus(kind: PrivacyQueueKind, status: string): boolean {
  const table = PRIVACY_TRANSITIONS[kind]
  return status in table && table[status].length === 0
}

// --- Export completeness helpers ---------------------------------------------

/**
 * Fetch EVERY row via skip/take paging — no silent 1000-row truncation.
 * The caller supplies a deterministic order (id asc) in fetchPage.
 */
export async function fetchAllPages<T>(
  fetchPage: (skip: number, take: number) => Promise<T[]>,
  pageSize = 500,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('pageSize must be a positive integer')
  const all: T[] = []
  for (let skip = 0; ; skip += pageSize) {
    const page = await fetchPage(skip, pageSize)
    all.push(...page)
    if (page.length < pageSize) return all
  }
}

/** BigInt-safe JSON: paise amounts serialise as strings, never throw. */
export function serializeExportJson(payload: unknown): string {
  return JSON.stringify(
    payload,
    (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
    2,
  )
}

// --- Erasure plan ---------------------------------------------------------
// Legal-retention exceptions (documented, not silently kept):
//  - Orders, payments, wallet ledger, invoices: retained for tax/GST +
//    drug-sale records. Patient-identifying free text is scrubbed;
//    amounts, dates, medicine lines and order codes stay for audit.
//  - AuditLog: retained (security/legal accountability).
//  - Prescriptions linked to a dispensed order: retained with the order
//    record, identifying free text scrubbed; unlinked ones are deleted.
//  - Appointment/lab/insurance/support/grievance shells: retained for
//    billing/dispute records with all free-text PHI scrubbed.
// Everything else PHI is deleted or anonymised. Account is deactivated,
// credentials/tokens/MFA/devices wiped and sessions revoked
// (tokenVersion increment) so it cannot be used again.
export interface ErasurePlanStep { target: string; action: 'DELETE' | 'ANONYMIZE' | 'RETAIN_LEGAL'; note: string }

export function erasurePlan(): ErasurePlanStep[] {
  return [
    { target: 'User', action: 'ANONYMIZE', note: 'name/email/phone replaced (random anon id), password/OTP/reset/FCM wiped, active=false, tokenVersion incremented (all sessions revoked)' },
    { target: 'UserDevice/UserMfa', action: 'DELETE', note: 'devices, MFA secret and recovery codes removed' },
    { target: 'Patient', action: 'ANONYMIZE', note: 'dob/gender/address/pincode/city/state/lat/lng/emergencyContact and all ABHA fields cleared' },
    { target: 'AbdmConsentArtefact/Event', action: 'DELETE', note: 'ABDM consent artefacts and events removed' },
    { target: 'Prescription (unlinked)', action: 'DELETE', note: 'with items, documents, versions and access logs' },
    { target: 'Prescription (order-linked)', action: 'RETAIN_LEGAL', note: 'drug-sale record; notes/document/token/family link scrubbed' },
    { target: 'LabOrder', action: 'ANONYMIZE', note: 'address/report references/collector details scrubbed; billing shell retained' },
    { target: 'Appointment', action: 'ANONYMIZE', note: 'reason/notes/meeting link scrubbed; billing shell retained' },
    { target: 'Order/Payment/Wallet', action: 'RETAIN_LEGAL', note: 'GST/tax books; delivery address/notes/OTP/proof scrubbed, wallet closed, ledger descriptions scrubbed' },
    { target: 'Insurance', action: 'ANONYMIZE', note: 'policy number enc/hash/last4/member id and all free text scrubbed; financial shell retained' },
    { target: 'SupportTicket/Message', action: 'ANONYMIZE', note: 'subject/description/message content/attachments scrubbed; SLA shell retained' },
    { target: 'Consent', action: 'DELETE', note: 'all revoked first (ConsentEvent kept), then rows removed' },
    { target: 'Review', action: 'ANONYMIZE', note: 'title/comment scrubbed, rating shell kept for aggregates' },
    { target: 'Notification', action: 'DELETE', note: 'in-app notifications removed' },
    { target: 'FamilyMember/RefillSchedule/MedicineRequest/MedicineSearchRequest/CarePlan/Address', action: 'DELETE', note: 'patient-owned PHI removed (shared address rows only unlinked)' },
    { target: 'Subscription', action: 'ANONYMIZE', note: 'cancelled, auto-renew off, provider subscription id scrubbed' },
    { target: 'AuditLog', action: 'RETAIN_LEGAL', note: 'accountability record; no PHI in metadata by policy' },
    { target: 'Private storage objects', action: 'DELETE', note: 'DB references scrubbed in-transaction; each object enqueued (DomainEvent outbox, same transaction) for the storage-purge worker with retry/backoff + audit; storagePurgePending = queue depth' },
  ]
}

export interface ErasureResult {
  summary: Record<string, number>
  retainedLegal: string[]
  /** Storage objects whose DB references were scrubbed; purge pending. */
  storagePurgePending: number
}

export class ErasureError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Execute erasure for a patient in ONE transaction. Caller must be an
 * admin with an APPROVED request; when requestId is supplied the request
 * is claimed (APPROVED -> EXECUTING) and completed inside the same
 * transaction — concurrent or repeat execution fails and rolls back.
 */
export async function executeErasure(
  patientId: string,
  admin: { userId: string; role: string },
  opts: { requestId?: string; reviewNote?: string | null; reason?: string | null; idempotencyKey?: string | null; makerChecker?: string | null } = {},
): Promise<ErasureResult> {
  if (!['ADMIN', 'SUPER_ADMIN'].includes(admin.role)) {
    throw new ErasureError('ERASURE_ADMIN_REQUIRED', 'Erasure execution requires an admin')
  }
  const { db } = await import('@/lib/db')
  const anon = `erased-${randomUUID()}`

  return db.$transaction(async (txRaw) => {
    const tx = txRaw as any
    const summary: Record<string, number> = {}
    const purgeTargets: StoragePurgeTarget[] = []
    const queueRef = (ref: string | null | undefined, bucket: string, kind: StoragePurgeTarget['kind']) => {
      const t = parseStorageRef(ref, bucket, kind)
      if (t) purgeTargets.push(t)
    }
    const count = (key: string, result: { count: number }) => { summary[key] = result.count }

    if (opts.requestId) {
      const claimed = await tx.dataRightsRequest.updateMany({
        where: { id: opts.requestId, patientId, type: 'ERASURE', status: 'APPROVED' },
        data: { status: 'EXECUTING', reviewedBy: admin.userId, reviewedAt: new Date() },
      })
      if (claimed.count !== 1) {
        throw new ErasureError('ERASURE_NOT_APPROVED', 'Erasure request is not in APPROVED state (already executed or not approved)')
      }
    }

    const patient = await tx.patient.findUnique({ where: { id: patientId }, select: { id: true, userId: true } })
    if (!patient) throw new ErasureError('PATIENT_NOT_FOUND', 'Patient not found')
    // Legal hold (HIGH 21): a LEGAL_HOLD_PLACED audit event against the
    // patient/user/request with no later release blocks erasure inside
    // the transaction — nothing is erased, request stays APPROVED.
    const holdEvents = await tx.auditLog.findMany({
      where: {
        action: { in: [LEGAL_HOLD_PLACED, LEGAL_HOLD_RELEASED] },
        OR: [
          { resourceType: 'Patient', resourceId: patientId },
          { resourceType: 'User', resourceId: patient.userId },
          ...(opts.requestId ? [{ resourceType: 'DataRightsRequest', resourceId: opts.requestId }] : []),
        ],
      },
      select: { action: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    const hold = evaluateLegalHold(holdEvents)
    if (hold.held) {
      throw new ErasureError(
        'ERASURE_LEGAL_HOLD',
        `Erasure is blocked by a legal hold placed ${hold.since ?? ''}. Release the hold (LEGAL_HOLD_RELEASED) before executing.`,
      )
    }
    const userId: string = patient.userId

    // A user who is also staff (doctor/pharmacy/lab/delivery) cannot be
    // anonymised by the patient flow without destroying staff records —
    // honest manual-review stop, nothing is erased or marked complete.
    const [doctor, pharmacy, lab, deliveryProfile, pharmacyMember] = await Promise.all([
      tx.doctor.findFirst({ where: { userId }, select: { id: true } }),
      tx.pharmacy.findFirst({ where: { userId }, select: { id: true } }),
      tx.lab.findFirst({ where: { userId }, select: { id: true } }),
      tx.deliveryPartnerProfile.findFirst({ where: { userId }, select: { id: true } }),
      tx.pharmacyMember.findFirst({ where: { userId }, select: { id: true } }),
    ])
    if (doctor || pharmacy || lab || deliveryProfile || pharmacyMember) {
      throw new ErasureError(
        'ERASURE_MANUAL_REVIEW_REQUIRED',
        'Account also holds a staff profile; patient erasure needs manual review so staff/legal records are not destroyed',
      )
    }

    // Revoke all consents first so no sharing continues during erasure.
    const active = await tx.consent.findMany({ where: { patientId, status: 'ACTIVE' }, select: { id: true } })
    for (const c of active) {
      await tx.consent.update({ where: { id: c.id }, data: { status: 'REVOKED', revokedAt: new Date() } })
      await tx.consentEvent.create({ data: { consentId: c.id, action: 'REVOKED', actorId: admin.userId } })
    }
    summary.consentsRevoked = active.length

    // ABDM artefacts/events.
    const artefacts = await tx.abdmConsentArtefact.findMany({ where: { patientId }, select: { id: true } })
    if (artefacts.length) {
      count('abdmEventsDeleted', await tx.abdmConsentEvent.deleteMany({
        where: { artefactId: { in: artefacts.map((a: any) => a.id) } },
      }))
      count('abdmArtefactsDeleted', await tx.abdmConsentArtefact.deleteMany({ where: { patientId } }))
    }

    // Care plans, medicine search/requests, refills, family access.
    count('carePlanCompletionsDeleted', await tx.carePlanItemCompletion.deleteMany({
      where: { item: { carePlan: { patientId } } },
    }))
    count('carePlanItemsDeleted', await tx.carePlanItem.deleteMany({ where: { carePlan: { patientId } } }))
    count('carePlansDeleted', await tx.carePlan.deleteMany({ where: { patientId } }))
    count('medicineSearchItemsDeleted', await tx.medicineRequestItem.deleteMany({
      where: { request: { patientId } },
    }))
    count('medicineSearchRequestsDeleted', await tx.medicineSearchRequest.deleteMany({ where: { patientId } }))
    count('medicineRequestsDeleted', await tx.medicineRequest.deleteMany({ where: { patientId } }))
    count('refillsDeleted', await tx.refillSchedule.deleteMany({ where: { patientId } }))
    count('familyAccessDeleted', await tx.familyMemberAccess.deleteMany({ where: { patientId } }))

    // Support: scrub content, keep SLA shell.
    count('supportMessagesScrubbed', await tx.supportMessage.updateMany({
      where: { ticket: { userId } },
      data: { content: '[erased]', attachments: null, senderId: null },
    }))
    count('supportTicketsScrubbed', await tx.supportTicket.updateMany({
      where: { userId },
      data: { subject: 'Erased', description: null, orderId: null },
    }))

    // Appointments + lab shells scrubbed.
    count('appointmentsScrubbed', await tx.appointment.updateMany({
      where: { patientId },
      data: { reason: null, notes: null, meetingLink: null, cancelledBy: null },
    }))
    const labOrders = await tx.labOrder.findMany({
      where: { patientId },
      select: { id: true, reportUrl: true, reportStorageKey: true, reportBucket: true },
    })
    for (const l of labOrders) {
      if (l.reportStorageKey) queueRef(l.reportStorageKey, l.reportBucket || 'lab-reports', 'lab-report')
      else queueRef(l.reportUrl, l.reportBucket || 'lab-reports', 'lab-report')
    }
    const labVersions = await tx.labReportVersion.findMany({
      where: { labOrder: { patientId } },
      select: { storageKey: true, bucket: true },
    })
    for (const v of labVersions) {
      if (v.storageKey && v.storageKey !== anon) queueRef(v.storageKey, v.bucket || 'lab-reports', 'lab-report-version')
    }
    count('labReportVersionsScrubbed', await tx.labReportVersion.updateMany({
      where: { labOrder: { patientId } },
      data: { storageKey: anon, amendmentNote: null, uploadedBy: null },
    }))
    count('labSampleRejectionsScrubbed', await tx.labSampleRejection.updateMany({
      where: { labOrder: { patientId } },
      data: { note: null },
    }))
    count('labOrdersScrubbed', await tx.labOrder.updateMany({
      where: { patientId },
      data: {
        address: null, pincode: null, reportUrl: null, reportStorageKey: null,
        reportUploadedBy: null, sampleCollectorName: null, sampleCollectorPhone: null,
        cancelReason: null, cancelledBy: null,
      },
    }))

    // Insurance shells scrubbed (policy identifiers destroyed).
    const insuranceDocRows = await tx.insuranceDocument.findMany({
      where: { OR: [{ claim: { patientId } }, { preAuth: { patientId } }] },
      select: { storageBucket: true, storageKey: true },
    })
    for (const d of insuranceDocRows) {
      if (d.storageKey && d.storageKey !== anon) queueRef(d.storageKey, d.storageBucket || 'insurance-docs', 'insurance-document')
    }
    count('insuranceDocumentsScrubbed', await tx.insuranceDocument.updateMany({
      where: { OR: [{ claim: { patientId } }, { preAuth: { patientId } }] },
      data: { storageKey: anon, fileName: 'erased', uploadedBy: anon },
    }))
    count('insuranceClaimsScrubbed', await tx.insuranceClaim.updateMany({
      where: { patientId },
      data: { description: null, queryText: null, rejectionReason: null },
    }))
    count('insurancePreAuthsScrubbed', await tx.insurancePreAuth.updateMany({
      where: { patientId },
      data: { treatmentSummary: 'Erased', diagnosisCode: null, queryText: null, rejectionReason: null },
    }))
    const policies = await tx.insurancePolicy.findMany({ where: { patientId }, select: { id: true } })
    for (const policy of policies) {
      await tx.insurancePolicy.update({
        where: { id: policy.id },
        data: {
          policyNumberEnc: anon, policyNumberHash: `${anon}-${policy.id}`,
          policyNumberLast4: '****', memberId: null, status: 'CANCELLED',
        },
      })
    }
    summary.insurancePoliciesScrubbed = policies.length

    // Prescriptions: unlinked deleted with children; order-linked retained scrubbed.
    const linkedRx = await tx.order.findMany({
      where: { patientId, prescriptionId: { not: null } }, select: { prescriptionId: true },
    })
    const linkedIds = new Set(linkedRx.map((o: any) => o.prescriptionId as string))
    const allRx = await tx.prescription.findMany({ where: { patientId }, select: { id: true, documentUrl: true } })
    for (const r of allRx) queueRef(r.documentUrl, 'prescriptions', 'prescription')
    const deletable = allRx.filter((r: any) => !linkedIds.has(r.id)).map((r: any) => r.id)
    if (deletable.length) {
      for (const d of await tx.prescriptionDocument.findMany({
        where: { prescriptionId: { in: deletable } }, select: { storagePath: true },
      })) queueRef(d.storagePath, 'prescriptions', 'prescription-document')
      await tx.prescriptionDocument.deleteMany({ where: { prescriptionId: { in: deletable } } })
      await tx.prescriptionVersion.deleteMany({ where: { prescriptionId: { in: deletable } } })
      await tx.prescriptionAccessLog.deleteMany({ where: { prescriptionId: { in: deletable } } })
      await tx.prescriptionItem.deleteMany({ where: { prescriptionId: { in: deletable } } })
      count('prescriptionsDeleted', await tx.prescription.deleteMany({ where: { id: { in: deletable } } }))
    }
    if (linkedIds.size) {
      for (const d of await tx.prescriptionDocument.findMany({
        where: { prescriptionId: { in: [...linkedIds] } }, select: { storagePath: true },
      })) queueRef(d.storagePath, 'prescriptions', 'prescription-document')
      await tx.prescriptionDocument.deleteMany({ where: { prescriptionId: { in: [...linkedIds] } } })
      await tx.prescriptionAccessLog.updateMany({
        where: { prescriptionId: { in: [...linkedIds] } },
        data: { reason: null, ipAddress: null },
      })
      count('prescriptionsRetainedLegal', await tx.prescription.updateMany({
        where: { id: { in: [...linkedIds] } },
        data: { notes: null, documentUrl: null, tokenNumber: null, familyMemberId: null },
      }))
    }
    count('familyMembersDeleted', await tx.familyMember.deleteMany({ where: { patientId } }))

    // Orders/payments/delivery/wallet: legal shells, identifying text scrubbed.
    count('orderStatusNotesScrubbed', await tx.orderStatusHistory.updateMany({
      where: { order: { patientId } },
      data: { notes: null },
    }))
    const deliveries = await tx.delivery.findMany({
      where: { order: { patientId } },
      select: { id: true, proofPhotoPath: true, proofPhotoBucket: true },
    })
    for (const d of deliveries) queueRef(d.proofPhotoPath, d.proofPhotoBucket || 'delivery-proof', 'delivery-proof')
    count('deliveriesScrubbed', await tx.delivery.updateMany({
      where: { order: { patientId } },
      data: {
        partnerName: null, partnerPhone: null, otp: null, otpHash: null,
        proofPhotoPath: null, proofPhotoBucket: null,
      },
    }))
    count('paymentsScrubbed', await tx.payment.updateMany({
      where: { order: { patientId } },
      data: { razorpaySignature: null },
    }))
    count('ordersScrubbed', await tx.order.updateMany({
      where: { patientId },
      data: { deliveryAddress: null, deliveryPincode: null, notes: null, pricingSnapshot: null, idempotencyKey: null },
    }))
    count('walletTransactionsScrubbed', await tx.walletTransaction.updateMany({
      where: { userId },
      data: { description: null },
    }))
    count('walletsClosed', await tx.wallet.updateMany({
      where: { userId },
      data: { status: 'CLOSED' },
    }))
    count('subscriptionsCancelled', await tx.subscription.updateMany({
      where: { userId },
      data: { status: 'CANCELLED', autoRenew: false, providerSubscriptionId: null, cancelledAt: new Date() },
    }))

    // Reviews, notifications, coupons, referrals, AI, grievances, requests.
    count('reviewsScrubbed', await tx.review.updateMany({
      where: { userId },
      data: { title: null, comment: null },
    }))
    count('notificationsDeleted', await tx.notification.deleteMany({ where: { userId } }))
    count('couponRedemptionsDeleted', await tx.couponRedemption.deleteMany({ where: { userId } }))
    count('referralsScrubbed', await tx.referral.updateMany({
      where: { OR: [{ referrerId: userId }, { referredUserId: userId }] },
      data: { referredEmail: null, referredPhone: null },
    }))
    await tx.referral.updateMany({
      where: { referredUserId: userId },
      data: { referredUserId: null },
    })
    count('aiUsageDeleted', await tx.aiUsage.deleteMany({ where: { userId } }))
    count('aiReviewsScrubbed', await tx.aiReviewItem.updateMany({
      where: { OR: [{ userId }, { patientId }] },
      data: { userId: anon, patientId: null, summary: 'Erased', payload: '{}' },
    }))
    count('grievancesScrubbed', await tx.grievance.updateMany({
      where: { OR: [{ userId }, { patientId }] },
      data: { subject: 'Erased', description: '[erased]', resolution: null },
    }))
    count('dataRightsReasonsScrubbed', await tx.dataRightsRequest.updateMany({
      where: { patientId },
      data: { reason: null },
    }))
    count('consentsDeleted', await tx.consent.deleteMany({ where: { patientId } }))

    // Addresses: unlink; delete rows no other party references.
    const userAddresses = await tx.userAddress.findMany({
      where: { userId }, select: { addressId: true },
    })
    count('addressLinksDeleted', await tx.userAddress.deleteMany({ where: { userId } }))
    let addressesDeleted = 0
    for (const link of userAddresses) {
      const [users, pharmacies, clinics] = await Promise.all([
        tx.userAddress.count({ where: { addressId: link.addressId } }),
        tx.pharmacyAddress.count({ where: { addressId: link.addressId } }),
        tx.clinicAddress.count({ where: { addressId: link.addressId } }),
      ])
      if (users + pharmacies + clinics === 0) {
        await tx.address.delete({ where: { id: link.addressId } })
        addressesDeleted++
      }
    }
    summary.addressesDeleted = addressesDeleted

    // Sessions/devices/MFA wiped; account anonymised and deactivated.
    count('devicesDeleted', await tx.userDevice.deleteMany({ where: { userId } }))
    count('mfaDeleted', await tx.userMfa.deleteMany({ where: { userId } }))
    await tx.patient.update({
      where: { id: patientId },
      data: {
        dob: null, gender: null, address: null, pincode: null, city: null, state: null,
        latitude: null, longitude: null, emergencyContact: null,
        abhaNumberEnc: null, abhaNumberHash: null, abhaNumberLast4: null,
        abhaAddress: null, abhaLinkedAt: null, abhaVerificationStatus: null,
        abhaVerifiedAt: null, abhaVerificationRef: null,
      },
    })
    await tx.user.update({
      where: { id: userId },
      data: {
        name: 'Erased user', email: `${anon}@erased.invalid`, phone: null, avatarUrl: null,
        passwordHash: null, otpHash: null, otpExpiry: null, otpPurpose: null,
        passwordResetToken: null, passwordResetExpiry: null, fcmToken: null,
        failedLoginAttempts: 0, lockedUntil: null, mustChangePassword: false,
        isVerified: false, active: false,
        tokenVersion: { increment: 1 },
      },
    })
    summary.sessionsRevoked = 1

    // Enqueue object purges atomically with the scrub (outbox pattern).
    const storagePurgePending = await enqueueStoragePurges(tx, purgeTargets, admin.userId)
    summary.storagePurgeQueued = storagePurgePending

    const retainedLegal = [
      'orders', 'payments', 'wallet-ledger', 'audit-log',
      'order-linked-prescriptions', 'appointment-lab-insurance-support-shells',
    ]
    await tx.auditLog.create({
      data: {
        actorId: admin.userId, actorRole: admin.role, action: 'DPDP_ERASURE_EXECUTED',
        resourceType: 'Patient', resourceId: patientId,
        metadata: JSON.stringify({
          summary, retainedLegal, storagePurgePending,
          reason: opts.reason ?? opts.reviewNote ?? null,
          idempotencyKey: opts.idempotencyKey ?? null,
          makerChecker: opts.makerChecker ?? null,
        }),
      },
    })

    if (opts.requestId) {
      const completed = await tx.dataRightsRequest.updateMany({
        where: { id: opts.requestId, status: 'EXECUTING' },
        data: {
          status: 'COMPLETED', completedAt: new Date(), reviewedBy: admin.userId,
          reviewNote: opts.reviewNote ?? null,
          resultSummary: JSON.stringify({ summary, retainedLegal, storagePurgePending }),
        },
      })
      if (completed.count !== 1) {
        throw new ErasureError('ERASURE_STATE_CHANGED', 'Erasure request state changed during execution; rolled back')
      }
    }
    return { summary, retainedLegal, storagePurgePending }
  }, { timeout: 60_000, maxWait: 10_000 })
}
