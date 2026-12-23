// Server-side lab helpers (90-day Partition E): ownership resolution,
// DTO shaping (report references never leave the server), and patient
// notifications. Pure rules live in src/lib/lab.ts.

import { db } from '@/lib/db'
import type { MockSession } from '@/lib/api'
import { licenceBlockReason, labPublicSelect } from '@/lib/licence'
import { hasPrivateReport, isLabStaffRole, nablBadge } from '@/lib/lab'
import { relay, channels, events } from '@/lib/realtime'
import { log } from '@/lib/logger'

/**
 * Resolve the lab a staff session operates. Ownership is checked against
 * the DB (lab.userId, or a doctor-owned lab), never trusted from the
 * client; the server-issued labId JWT claim is only a fallback for
 * operator accounts with no direct Lab row (same pattern as licences/me).
 */
export async function resolveStaffLab(session: MockSession) {
  if (!isLabStaffRole(session.role)) return null
  const own = await db.lab.findFirst({
    where: { OR: [{ userId: session.userId }, { ownerDoctor: { userId: session.userId } }] },
  })
  if (own) return own
  if (session.labId) return db.lab.findUnique({ where: { id: session.labId } })
  return null
}

export async function resolvePatientId(session: MockSession): Promise<string | null> {
  if (session.patientId) return session.patientId
  const patient = await db.patient.findUnique({
    where: { userId: session.userId },
    select: { id: true },
  })
  return patient?.id ?? null
}

export const labOrderInclude = {
  lab: { select: labPublicSelect },
  test: true,
  patient: {
    select: {
      id: true,
      userId: true,
      user: { select: { id: true, name: true, phone: true, preferredLanguage: true } },
    },
  },
} as const

type LabOrderRow = {
  id: string
  orderCode: string
  patientId: string
  labId: string
  testId: string
  status: string
  scheduledAt: Date
  homeCollection: boolean
  address: string | null
  pincode: string | null
  price: bigint
  paymentStatus: string
  reportUrl: string | null
  createdAt: Date
  updatedAt: Date
  lab?: unknown
  test?: unknown
  patient?: { id: string; userId: string; user?: { name: string; phone: string | null } | null } | null
}

/**
 * Shape a lab order for the wire. The stored report reference is NEVER
 * exposed — clients get `hasReport` and must call
 * GET /lab-orders/[id]/report for a short-lived signed URL.
 * Patient contact details are included only for lab/admin viewers who
 * need them for sample collection.
 */
export function labOrderDto(order: LabOrderRow, viewer: 'patient' | 'lab' | 'admin') {
  const { reportUrl, patient, ...rest } = order
  return {
    ...rest,
    price: Number(order.price), // paise
    hasReport: hasPrivateReport(reportUrl),
    reportAvailable:
      hasPrivateReport(reportUrl) &&
      (order.status === 'REPORT_READY' || order.status === 'DELIVERED'),
    patient:
      viewer === 'patient'
        ? undefined
        : patient
          ? { id: patient.id, name: patient.user?.name ?? null, phone: patient.user?.phone ?? null }
          : null,
  }
}

/** Lab profile block for staff/patient payloads, incl. licence gate state
 *  and the NABL badge (verified+unexpired only; fields pending schema). */
export function labProfileDto(lab: Record<string, unknown> & { id: string; name: string }) {
  const block = licenceBlockReason(lab as never, 'Lab')
  return {
    id: lab.id,
    name: lab.name,
    verificationStatus: (lab.verificationStatus as string) ?? 'PENDING',
    licenceValid: block === null,
    licenceBlockReason: block,
    nabl: nablBadge(lab as never),
  }
}

const STATUS_TITLES: Record<string, string> = {
  BOOKED: 'Lab Test Booked',
  SAMPLE_COLLECTED: 'Sample Collected',
  PROCESSING: 'Sample Processing',
  REPORT_READY: 'Lab Report Ready',
  DELIVERED: 'Lab Report Delivered',
  CANCELLED: 'Lab Order Cancelled',
}

/**
 * Notify the patient about a lab order status change: in-app Notification
 * + realtime relay always; on REPORT_READY also a best-effort SMS via the
 * existing messaging facade when a DLT template is configured
 * (MSG91_TEMPLATE_LAB_REPORT_READY). The SMS carries only the order code —
 * no test name or result (PHI minimisation). Messaging is fail-closed:
 * when unconfigured nothing is sent and nothing claims it was; the attempt
 * outcome is audit-logged either way. There is no notification-preference
 * model yet, so no opt-out check is possible (noted in E-lab.md).
 */
export async function notifyLabOrderStatus(args: {
  orderId: string
  orderCode: string
  testName: string
  status: string
  patientUserId: string
  patientPhone?: string | null
  patientLang?: string | null
}): Promise<void> {
  const title = STATUS_TITLES[args.status] || `Lab ${args.status}`
  const message =
    args.status === 'REPORT_READY'
      ? `Your ${args.testName} report (order ${args.orderCode}) is ready. Open the app to download it.`
      : `Your ${args.testName} test (order ${args.orderCode}) is now ${args.status.replace(/_/g, ' ').toLowerCase()}.`

  await db.notification.create({
    data: {
      userId: args.patientUserId,
      type: `LAB_${args.status}`,
      title,
      message,
      // No report URL/reference in notification data — download goes
      // through the ownership-checked report endpoint.
      data: JSON.stringify({ orderId: args.orderId, status: args.status }),
    },
  }).catch((e) => log.warn({ msg: '[lab] notification create failed:', err: e?.message }))

  await relay({
    channel: channels.user(args.patientUserId),
    event: events.NOTIFICATION,
    payload: { type: `LAB_${args.status}`, title, message, orderId: args.orderId },
  }).catch(() => {})

  if (args.status !== 'REPORT_READY' || !args.patientPhone) return
  const templateId = (process.env.MSG91_TEMPLATE_LAB_REPORT_READY || '').trim()
  let outcome = 'not-configured'
  if (templateId) {
    try {
      const { sendSms } = await import('@/lib/messaging')
      await sendSms({
        to: args.patientPhone,
        body: `Your lab report for order ${args.orderCode} is ready. Open the app to download it.`,
        templateId,
        vars: { orderCode: args.orderCode },
      })
      outcome = 'sent'
    } catch (err) {
      outcome = `failed:${(err as { code?: string })?.code || 'UNKNOWN'}`
    }
  }
  await db.auditLog.create({
    data: {
      actorId: null,
      actorRole: 'SYSTEM',
      action: 'LAB_REPORT_READY_SMS',
      resourceType: 'LabOrder',
      resourceId: args.orderId,
      metadata: JSON.stringify({ orderCode: args.orderCode, outcome }),
    },
  }).catch(() => {})
}
