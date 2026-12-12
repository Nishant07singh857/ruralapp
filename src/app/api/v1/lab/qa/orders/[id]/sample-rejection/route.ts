// /api/v1/lab/qa/orders/[id]/sample-rejection
// POST: lab staff (own lab) reject the sample with a structured reason.
//   Creates a LabSampleRejection record, moves the order sample state to
//   RECOLLECTION_REQUESTED, notifies the patient (order code + reason,
//   no result PHI) and audit-logs. The order itself is NOT cancelled —
//   recollection continues on the same order.
// GET: rejection history (owning patient / own lab / admin).
// Schema additions: ruralapp-180d-parts/B/schema-proposal.txt.

import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, requireRole, getSession } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { isAdminRole, isLabStaffRole } from '@/lib/lab'
import { resolvePatientId, resolveStaffLab } from '@/lib/lab-server'
import { relay, channels, events } from '@/lib/realtime'
import {
  SAMPLE_REJECTION_REASONS,
  sampleRejectionBlockReason,
  sampleRejectionPatientMessage,
  sampleStateAfterRejection,
} from '@/lib/lab-qa'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'

const paramsSchema = z.object({ id: idSchema })
const postBodySchema = z.object({
  reason: z.enum(SAMPLE_REJECTION_REASONS),
  note: longTextSchema.nullable().optional(),
})

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function loadOrder(id: string) {
  return dbx.labOrder.findUnique({
    where: { id },
    include: {
      test: { select: { id: true, name: true } },
      patient: { select: { id: true, userId: true } },
    },
  })
}

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['LAB_ADMIN', 'LAB_OPERATOR'])
  if (!session) return fail({ code: 'FORBIDDEN', message: 'Lab staff access required' }, 403)
  if (typeof dbx.labSampleRejection?.create !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Sample-rejection storage is not migrated yet' }, 503)
  }
  const lab = await resolveStaffLab(session)
  if (!lab) return fail({ code: 'FORBIDDEN', message: 'Lab profile not found' }, 403)

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const { reason, note } = parsedBody.data

  const order = await loadOrder(id)
  if (!order || order.labId !== lab.id) return notFound('Lab order not found')

  const block = sampleRejectionBlockReason({
    orderStatus: order.status,
    sampleState: order.sampleState ?? null,
    reason,
    note,
  })
  if (block) return badRequest(block, 'SAMPLE_REJECTION')

  let rejection
  try {
    rejection = await dbx.labSampleRejection.create({
      data: {
        labOrderId: id,
        labId: lab.id,
        reason,
        note: note?.trim() || null,
        rejectedBy: session.userId,
        rejectedAt: new Date(),
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Sample-rejection storage is not migrated yet' }, 503)
    }
    throw err
  }

  // Sample-state column is part of the same proposal; the rejection row
  // is the source of truth if the column lags.
  await dbx.labOrder.update({
    where: { id },
    data: { sampleState: sampleStateAfterRejection(), sampleRejectedAt: new Date() },
  }).catch(() => undefined)

  const message = sampleRejectionPatientMessage(order.orderCode, reason)
  if (order.patient?.userId) {
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: 'LAB_SAMPLE_REJECTED',
        title: 'Sample Recollection Needed',
        message,
        data: JSON.stringify({ orderId: id, reason }),
      },
    }).catch(() => {})
    await relay({
      channel: channels.user(order.patient.userId),
      event: events.NOTIFICATION,
      payload: { type: 'LAB_SAMPLE_REJECTED', title: 'Sample Recollection Needed', message, orderId: id },
    }).catch(() => {})
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'LAB_SAMPLE_REJECTED', resourceType: 'LabOrder', resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, labId: lab.id, reason, rejectionId: rejection.id }),
    },
  }).catch(() => undefined)

  return ok({
    rejection: {
      id: rejection.id, reason, note: rejection.note,
      rejectedBy: rejection.rejectedBy, rejectedAt: rejection.rejectedAt,
    },
    sampleState: sampleStateAfterRejection(),
  }, 201)
}

async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const order = await loadOrder(id)
  if (!order) return notFound('Lab order not found')
  let allowed = isAdminRole(session.role)
  if (!allowed && isLabStaffRole(session.role)) {
    const lab = await resolveStaffLab(session)
    allowed = !!lab && lab.id === order.labId
  }
  if (!allowed && session.role === 'PATIENT') {
    const patientId = await resolvePatientId(session)
    allowed = !!patientId && patientId === order.patientId
  }
  if (!allowed) return notFound('Lab order not found')

  let rows: any[]
  try {
    rows = await dbx.labSampleRejection.findMany({
      where: { labOrderId: id },
      orderBy: { rejectedAt: 'asc' },
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.labSampleRejection?.findMany !== 'function') {
      return fail({ code: 'SCHEMA_PENDING', message: 'Sample-rejection storage is not migrated yet' }, 503)
    }
    throw err
  }

  const isPatient = session.role === 'PATIENT'
  return ok({
    sampleState: order.sampleState ?? null,
    items: rows.map((r: any) => ({
      id: r.id, reason: r.reason,
      note: isPatient ? null : r.note, // internal note stays internal
      rejectedAt: r.rejectedAt,
    })),
  })
}

export const POST = withObservability({ name: 'lab.qa.sample-rejection.post' }, postHandler)
export const GET = withObservability({ name: 'lab.qa.sample-rejection.get' }, getHandler)
