import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import {
  getInsuranceConfig, checklistStatus, hasPreAuthApproval, validateClaimCreation,
  CLAIM_TYPES, SERVICE_TYPES,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

function serializeClaim(c: any) {
  const docs: any[] = c.documents ?? []
  const checklist = checklistStatus(
    {
      claimType: c.claimType, serviceType: c.serviceType,
      hasPreAuthApproval: hasPreAuthApproval(c.preAuth),
    },
    docs.map((d) => d.docType),
  )
  return {
    id: c.id,
    policyId: c.policyId,
    insurerName: c.policy?.insurerName ?? null,
    preAuthId: c.preAuthId ?? null,
    claimType: c.claimType,
    serviceType: c.serviceType,
    status: c.status,
    description: c.description ?? null,
    claimedAmountPaise: Number(c.claimedAmountPaise),
    approvedAmountPaise: c.approvedAmountPaise != null ? Number(c.approvedAmountPaise) : null,
    settledAmountPaise: c.settledAmountPaise != null ? Number(c.settledAmountPaise) : null,
    insurerClaimRef: c.insurerClaimRef ?? null,
    queryText: c.queryText ?? null,
    rejectionReason: c.rejectionReason ?? null,
    submittedAt: c.submittedAt ?? null,
    decidedAt: c.decidedAt ?? null,
    settledAt: c.settledAt ?? null,
    documents: docs.map((d) => ({
      id: d.id, docType: d.docType, fileName: d.fileName,
      mimeType: d.mimeType, sizeBytes: d.sizeBytes, status: d.status,
      createdAt: d.createdAt,
    })),
    checklist,
    createdAt: c.createdAt,
  }
}

function schemaPending() {
  return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
}

// GET /api/v1/insurance/claims — patient's claims with document checklist.
async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  try {
    const items = await dbx.insuranceClaim.findMany({
      where: { patientId: session.patientId },
      include: {
        policy: { select: { insurerName: true } },
        preAuth: { select: { status: true } },
        documents: { orderBy: { createdAt: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
    return ok({
      items: items.map(serializeClaim),
      providerConfigured: getInsuranceConfig().configured,
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

const postBodySchema = z.object({
  policyId: idSchema,
  preAuthId: idSchema.optional(),
  claimType: z.enum(CLAIM_TYPES),
  serviceType: z.enum(SERVICE_TYPES),
  claimedAmountPaise: z.number().int().positive().max(1_000_000_000),
  description: z.string().trim().max(1000).optional(),
  orderId: idSchema.optional(),
  appointmentId: idSchema.optional(),
  labOrderId: idSchema.optional(),
})

// POST /api/v1/insurance/claims — create a DRAFT claim. Documents are
// uploaded separately; submission (./[id]/submit) requires a complete
// checklist and a configured TPA, and fails closed otherwise.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const parsed = await parseBody(req, postBodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  let policy: any
  let preAuth: any = null
  let existingClaims: any[] = []
  try {
    policy = await dbx.insurancePolicy.findFirst({
      where: { id: body.policyId, patientId: session.patientId },
    })
    if (policy && body.preAuthId) {
      preAuth = await dbx.insurancePreAuth.findFirst({
        where: { id: body.preAuthId, patientId: session.patientId, policyId: body.policyId },
      })
    }
    if (policy) {
      existingClaims = await dbx.insuranceClaim.findMany({
        where: { policyId: body.policyId, patientId: session.patientId },
        select: {
          id: true, claimType: true, serviceType: true, status: true,
          claimedAmountPaise: true, approvedAmountPaise: true, preAuthId: true,
          orderId: true, appointmentId: true, labOrderId: true, createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 500,
      })
    }
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
  if (!policy) return badRequest('Policy not found')
  if (body.preAuthId && !preAuth) return badRequest('Pre-auth not found for this policy')
  // Cashless requires an APPROVED pre-auth; policy must be verified/eligible/
  // in force; amount capped by remaining sum insured + pre-auth approval;
  // duplicate event/amount claims rejected. Fail closed (lib/insurance).
  const guardError = validateClaimCreation({
    candidate: {
      claimType: body.claimType, serviceType: body.serviceType,
      claimedAmountPaise: body.claimedAmountPaise,
      patientId: session.patientId, policyId: body.policyId,
      preAuthId: body.preAuthId ?? null, orderId: body.orderId ?? null,
      appointmentId: body.appointmentId ?? null, labOrderId: body.labOrderId ?? null,
    },
    policy,
    preAuth,
    existingClaims: existingClaims.map((c: any) => ({
      ...c, claimedAmountPaise: Number(c.claimedAmountPaise),
    })),
  })
  if (guardError) return badRequest(guardError.message, guardError.code)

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

  let claim: any
  try {
    claim = await dbx.insuranceClaim.create({
      data: {
        patientId: session.patientId,
        policyId: body.policyId,
        preAuthId: body.preAuthId ?? null,
        claimType: body.claimType,
        serviceType: body.serviceType,
        status: 'DRAFT',
        description: body.description ?? null,
        claimedAmountPaise: BigInt(body.claimedAmountPaise),
        orderId: body.orderId ?? null,
        appointmentId: body.appointmentId ?? null,
        labOrderId: body.labOrderId ?? null,
        createdBy: session.userId,
      },
      include: { policy: { select: { insurerName: true } }, preAuth: { select: { status: true } }, documents: true },
    })
    await dbx.insuranceStatusHistory.create({
      data: {
        entityType: 'CLAIM', entityId: claim.id, fromStatus: null, toStatus: 'DRAFT',
        actorId: session.userId, actorRole: session.role, source: 'PATIENT',
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_CLAIM_CREATED',
      resourceType: 'InsuranceClaim', resourceId: claim.id,
      metadata: JSON.stringify({
        claimType: body.claimType, serviceType: body.serviceType,
        claimedAmountPaise: body.claimedAmountPaise,
      }),
    },
  }).catch(() => undefined)

  return ok({ claim: serializeClaim(claim) }, 201)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
