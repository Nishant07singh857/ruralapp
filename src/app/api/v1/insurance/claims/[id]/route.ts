import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import {
  assertClaimTransition, InsuranceTransitionError, checklistStatus, hasPreAuthApproval,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any
const paramsSchema = z.object({ id: idSchema })
const patchBodySchema = z.object({ action: z.enum(['cancel']) })

function schemaPending() {
  return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
}

// GET /api/v1/insurance/claims/[id] — claim detail, documents, checklist,
// status history (the patient claim tracker).
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  let claim: any
  let history: any[] = []
  try {
    claim = await dbx.insuranceClaim.findFirst({
      where: { id, patientId: session.patientId },
      include: {
        policy: { select: { insurerName: true } },
        preAuth: { select: { status: true } },
        documents: { orderBy: { createdAt: 'asc' } },
      },
    })
    if (claim) {
      history = await dbx.insuranceStatusHistory.findMany({
        where: { entityType: 'CLAIM', entityId: id },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }).catch(() => [])
    }
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
  if (!claim) return notFound('Claim not found')

  const checklist = checklistStatus(
    {
      claimType: claim.claimType, serviceType: claim.serviceType,
      hasPreAuthApproval: hasPreAuthApproval(claim.preAuth),
    },
    (claim.documents ?? []).map((d: any) => d.docType),
  )

  return ok({
    claim: {
      id: claim.id,
      policyId: claim.policyId,
      insurerName: claim.policy?.insurerName ?? null,
      preAuthId: claim.preAuthId ?? null,
      claimType: claim.claimType,
      serviceType: claim.serviceType,
      status: claim.status,
      description: claim.description ?? null,
      claimedAmountPaise: Number(claim.claimedAmountPaise),
      approvedAmountPaise: claim.approvedAmountPaise != null ? Number(claim.approvedAmountPaise) : null,
      settledAmountPaise: claim.settledAmountPaise != null ? Number(claim.settledAmountPaise) : null,
      insurerClaimRef: claim.insurerClaimRef ?? null,
      queryText: claim.queryText ?? null,
      rejectionReason: claim.rejectionReason ?? null,
      submittedAt: claim.submittedAt ?? null,
      decidedAt: claim.decidedAt ?? null,
      settledAt: claim.settledAt ?? null,
      createdAt: claim.createdAt,
    },
    documents: (claim.documents ?? []).map((d: any) => ({
      id: d.id, docType: d.docType, fileName: d.fileName, mimeType: d.mimeType,
      sizeBytes: d.sizeBytes, status: d.status, createdAt: d.createdAt,
    })),
    checklist,
    history: history.map((h: any) => ({
      fromStatus: h.fromStatus, toStatus: h.toStatus, source: h.source,
      note: h.note ?? null, createdAt: h.createdAt,
    })),
  })
}

// PATCH /api/v1/insurance/claims/[id] — patient actions. Only cancel
// (DRAFT only, per state machine); decisions belong to TPA/admin.
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const parsed = await parseBody(req, patchBodySchema)
  if (!parsed.ok) return parsed.response

  let claim: any
  try {
    claim = await dbx.insuranceClaim.findFirst({
      where: { id, patientId: session.patientId }, select: { id: true, status: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
  if (!claim) return notFound('Claim not found')

  try {
    assertClaimTransition(claim.status, 'CANCELLED')
  } catch (err) {
    if (err instanceof InsuranceTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  await dbx.insuranceClaim.update({ where: { id }, data: { status: 'CANCELLED' } })
  await dbx.insuranceStatusHistory.create({
    data: {
      entityType: 'CLAIM', entityId: id, fromStatus: claim.status, toStatus: 'CANCELLED',
      actorId: session.userId, actorRole: session.role, source: 'PATIENT',
    },
  }).catch(() => undefined)
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_CLAIM_CANCELLED',
      resourceType: 'InsuranceClaim', resourceId: id,
    },
  }).catch(() => undefined)

  return ok({ id, status: 'CANCELLED' })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
