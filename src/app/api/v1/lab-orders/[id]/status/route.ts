import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, fail, roleGate } from '@/lib/api'
import { licenceBlockReason } from '@/lib/licence'
import {
  LAB_ORDER_STATUSES,
  hasPrivateReport,
  labActorForRole,
  labTransitionBlockReason,
  labTransitionNeedsValidLicence,
} from '@/lib/lab'
import {
  labOrderDto,
  labOrderInclude,
  notifyLabOrderStatus,
  resolvePatientId,
  resolveStaffLab,
} from '@/lib/lab-server'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const postBodySchema = z.object({
  status: z.enum(LAB_ORDER_STATUSES),
  // Optional context, audit-logged (columns pending schema — see E-lab.md).
  cancelReason: shortTextSchema.nullable().optional(),
  sampleCollectorName: shortTextSchema.nullable().optional(),
  notes: shortTextSchema.nullable().optional(),
  // Legacy insecure path: a client-supplied report URL is never accepted.
  reportUrl: z.unknown().optional(),
})

const postParamsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'

// POST /api/v1/lab-orders/[id]/status — guarded state machine.
// Body: { status, cancelReason?, sampleCollectorName?, notes? }
// Lab staff (own lab) / admin drive the pipeline; patients may only
// cancel their own BOOKED order. REPORT_READY requires an uploaded
// private report (POST .../report); SAMPLE_COLLECTED/PROCESSING require
// the lab licence to be verified + unexpired.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const gate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
  if (!gate.session) return gate.response
  const session = gate.session
  const actor = labActorForRole(session.role)
  if (!actor) return forbidden('Access denied')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  if (body.reportUrl !== undefined) {
    return badRequest('reportUrl is not accepted — upload the report file via POST /lab-orders/[id]/report')
  }
  const nextStatus = body.status

  const order = await db.labOrder.findUnique({
    where: { id },
    include: { lab: true, test: true, patient: { include: { user: { select: { id: true, name: true, phone: true, preferredLanguage: true } } } } },
  })
  if (!order) return notFound('Lab order not found')

  // Ownership (404 for non-owners — existence is not leaked).
  if (actor === 'patient') {
    const patientId = await resolvePatientId(session)
    if (!patientId || patientId !== order.patientId) return notFound('Lab order not found')
  } else if (actor === 'lab') {
    const lab = await resolveStaffLab(session)
    if (!lab || lab.id !== order.labId) return notFound('Lab order not found')
  }

  const block = labTransitionBlockReason({
    from: order.status,
    to: nextStatus,
    actor,
    hasReport: hasPrivateReport(order.reportUrl),
  })
  if (block) return badRequest(block)

  if (actor === 'lab' && labTransitionNeedsValidLicence(nextStatus)) {
    const licenceBlock = licenceBlockReason(order.lab, 'Lab')
    if (licenceBlock) return forbidden(licenceBlock)
  }
  if (nextStatus === 'CANCELLED' && actor !== 'patient' && !(body.cancelReason || '').trim()) {
    return badRequest('cancelReason is required when the lab/admin cancels')
  }

  // Optimistic concurrency: only transition from the status we checked.
  const { count } = await db.labOrder.updateMany({
    where: { id, status: order.status },
    data: { status: nextStatus },
  })
  if (count === 0) {
    return fail({ code: 'CONFLICT', message: 'Order status changed — refresh and retry' }, 409)
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `LAB_${nextStatus}`,
      resourceType: 'LabOrder',
      resourceId: id,
      metadata: JSON.stringify({
        orderCode: order.orderCode,
        from: order.status,
        to: nextStatus,
        cancelReason: body.cancelReason || null,
        // Sample collector + notes have no columns yet (E-lab.md); the
        // audit trail is their honest home until the schema lands.
        sampleCollectorName: nextStatus === 'SAMPLE_COLLECTED' ? body.sampleCollectorName || null : null,
        notes: body.notes || null,
      }),
    },
  })

  await notifyLabOrderStatus({
    orderId: id,
    orderCode: order.orderCode,
    testName: order.test.name,
    status: nextStatus,
    patientUserId: order.patient.userId,
    patientPhone: order.patient.user?.phone,
    patientLang: order.patient.user?.preferredLanguage,
  })

  const updated = await db.labOrder.findUnique({ where: { id }, include: labOrderInclude })
  return ok({ order: labOrderDto(updated as never, actor) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
