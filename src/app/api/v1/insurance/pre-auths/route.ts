import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import { getInsuranceConfig, isPolicyInForce, SERVICE_TYPES } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

function serializePreAuth(p: any) {
  return {
    id: p.id,
    policyId: p.policyId,
    insurerName: p.policy?.insurerName ?? null,
    serviceType: p.serviceType,
    status: p.status,
    diagnosisCode: p.diagnosisCode ?? null,
    treatmentSummary: p.treatmentSummary,
    estimatedAmountPaise: Number(p.estimatedAmountPaise),
    approvedAmountPaise: p.approvedAmountPaise != null ? Number(p.approvedAmountPaise) : null,
    insurerRef: p.insurerRef ?? null,
    queryText: p.queryText ?? null,
    rejectionReason: p.rejectionReason ?? null,
    orderId: p.orderId ?? null,
    appointmentId: p.appointmentId ?? null,
    labOrderId: p.labOrderId ?? null,
    submittedAt: p.submittedAt ?? null,
    decidedAt: p.decidedAt ?? null,
    createdAt: p.createdAt,
  }
}

function schemaPending() {
  return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
}

// GET /api/v1/insurance/pre-auths — patient's pre-authorizations.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  try {
    const items = await dbx.insurancePreAuth.findMany({
      where: { patientId: session.patientId },
      include: { policy: { select: { insurerName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    return ok({
      items: items.map(serializePreAuth),
      providerConfigured: getInsuranceConfig().configured,
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

const postBodySchema = z.object({
  policyId: idSchema,
  serviceType: z.enum(SERVICE_TYPES),
  treatmentSummary: z.string().trim().min(3).max(1000),
  diagnosisCode: z.string().trim().max(32).optional(),
  estimatedAmountPaise: z.number().int().positive().max(1_000_000_000),
  orderId: idSchema.optional(),
  appointmentId: idSchema.optional(),
  labOrderId: idSchema.optional(),
})

// POST /api/v1/insurance/pre-auths — create a DRAFT pre-auth. Submission
// to the TPA is a separate step (./[id]/submit) and fails closed with
// 503 until a provider is configured; a draft claims nothing.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  let policy: any
  try {
    policy = await dbx.insurancePolicy.findFirst({
      where: { id: body.policyId, patientId: session.patientId },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
  if (!policy) return badRequest('Policy not found')
  if (!isPolicyInForce(policy)) {
    return badRequest('Policy is not in force (expired, cancelled, or not yet started)', 'POLICY_NOT_IN_FORCE')
  }
  if (policy.verificationStatus !== 'VERIFIED' || policy.eligibilityStatus !== 'ELIGIBLE') {
    return badRequest('Policy must be verified and eligible before a pre-auth can be filed', 'POLICY_NOT_VERIFIED')
  }
  if (policy.sumInsuredPaise == null) {
    return badRequest('Sum insured is not recorded for this policy; eligibility must be re-checked', 'POLICY_SUM_INSURED_UNKNOWN')
  }
  if (BigInt(body.estimatedAmountPaise) > BigInt(policy.sumInsuredPaise)) {
    return badRequest('Estimated amount exceeds the sum insured', 'CLAIM_EXCEEDS_SUM_INSURED')
  }

  // Linked care records must belong to this patient.
  if (body.orderId) {
    const order = await db.order.findFirst({
      where: { id: body.orderId, patientId: session.patientId }, select: { id: true },
    })
    if (!order) return badRequest('Order not found')
  }
  if (body.appointmentId) {
    const appt = await db.appointment.findFirst({
      where: { id: body.appointmentId, patientId: session.patientId }, select: { id: true },
    })
    if (!appt) return badRequest('Appointment not found')
  }
  if (body.labOrderId) {
    const lab = await db.labOrder.findFirst({
      where: { id: body.labOrderId, patientId: session.patientId }, select: { id: true },
    })
    if (!lab) return badRequest('Lab order not found')
  }

  let preAuth: any
  try {
    preAuth = await dbx.insurancePreAuth.create({
      data: {
        patientId: session.patientId,
        policyId: body.policyId,
        serviceType: body.serviceType,
        status: 'DRAFT',
        diagnosisCode: body.diagnosisCode ?? null,
        treatmentSummary: body.treatmentSummary,
        estimatedAmountPaise: BigInt(body.estimatedAmountPaise),
        orderId: body.orderId ?? null,
        appointmentId: body.appointmentId ?? null,
        labOrderId: body.labOrderId ?? null,
        createdBy: session.userId,
      },
      include: { policy: { select: { insurerName: true } } },
    })
    await dbx.insuranceStatusHistory.create({
      data: {
        entityType: 'PREAUTH', entityId: preAuth.id, fromStatus: null, toStatus: 'DRAFT',
        actorId: session.userId, actorRole: session.role, source: 'PATIENT',
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_PREAUTH_CREATED',
      resourceType: 'InsurancePreAuth', resourceId: preAuth.id,
      metadata: JSON.stringify({ serviceType: body.serviceType, estimatedAmountPaise: body.estimatedAmountPaise }),
    },
  }).catch(() => undefined)

  return ok({ preAuth: serializePreAuth(preAuth) }, 201)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
