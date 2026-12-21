import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail } from '@/lib/api'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { verifyCallbackSecret } from '@/lib/abdm'
import {
  canRecordDecision, classifyApproval, validateApprovedAmount,
  assertPreAuthTransition, assertClaimTransition, InsuranceTransitionError,
  validateSettledAmount,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const bodySchema = z.object({
  entityType: z.enum(['PREAUTH', 'CLAIM']),
  // Insurer/TPA reference given at submission; identifies the record.
  insurerRef: z.string().trim().min(1).max(256),
  status: z.enum([
    'QUERIED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED',
    'REJECTED', 'SETTLED',
  ]),
  approvedAmountPaise: z.number().int().min(0).max(1_000_000_000).optional(),
  settledAmountPaise: z.number().int().min(0).max(1_000_000_000).optional(),
  queryText: z.string().trim().max(2000).optional(),
  rejectionReason: z.string().trim().max(2000).optional(),
})

// POST /api/v1/insurance/callback — TPA/insurer status + decision
// notifications. Secret-authenticated (INSURANCE_CALLBACK_SECRET);
// unconfigured => 503, wrong secret => 401. State machine enforced;
// approval label re-derived from amounts (classifyApproval) so an
// "APPROVED" for less than requested is stored PARTIALLY_APPROVED.
async function POSTHandler(req: NextRequest) {
  const expected = process.env.INSURANCE_CALLBACK_SECRET
  if (!expected?.trim()) {
    return fail({ code: 'CALLBACK_NOT_CONFIGURED', message: 'Insurance callback is not configured' }, 503)
  }
  if (!verifyCallbackSecret(req.headers.get('x-insurance-callback-secret'), expected)) {
    return fail({ code: 'UNAUTHORIZED', message: 'Invalid callback secret' }, 401)
  }
  if (!canRecordDecision('TPA_CALLBACK')) {
    return fail({ code: 'FORBIDDEN', message: 'Decisions cannot be recorded from this source' }, 403)
  }

  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const isPreAuth = body.entityType === 'PREAUTH'

  let record: any
  try {
    record = isPreAuth
      ? await dbx.insurancePreAuth.findFirst({ where: { insurerRef: body.insurerRef } })
      : await dbx.insuranceClaim.findFirst({ where: { insurerClaimRef: body.insurerRef } })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance schema not migrated yet' }, 503)
    }
    throw err
  }
  if (!record) return fail({ code: 'NOT_FOUND', message: 'No record matches this insurer reference' }, 404)

  const requestedPaise = Number(isPreAuth ? record.estimatedAmountPaise : record.claimedAmountPaise)
  let nextStatus: string = body.status
  const data: Record<string, unknown> = {}

  if (['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'].includes(body.status)) {
    if (body.approvedAmountPaise == null && body.status !== 'REJECTED') {
      return badRequest('approvedAmountPaise is required for an approval decision')
    }
    const approved = body.status === 'REJECTED' ? 0 : (body.approvedAmountPaise as number)
    const amountError = validateApprovedAmount(requestedPaise, approved)
    if (amountError) return badRequest(amountError)
    nextStatus = classifyApproval(requestedPaise, approved)
    data.approvedAmountPaise = BigInt(approved)
    data.decidedAt = new Date()
    data.decisionSource = 'TPA_CALLBACK'
    if (nextStatus === 'REJECTED') {
      data.rejectionReason = body.rejectionReason ?? 'Rejected by insurer'
    }
  }
  if (body.status === 'QUERIED') data.queryText = body.queryText ?? null
  if (body.status === 'SETTLED') {
    if (isPreAuth) return badRequest('Pre-auths cannot be SETTLED; settlement applies to claims')
    const settledError = validateSettledAmount(record.approvedAmountPaise, body.settledAmountPaise)
    if (settledError) return badRequest(settledError, 'SETTLED_EXCEEDS_APPROVED')
    data.settledAmountPaise = body.settledAmountPaise != null
      ? BigInt(body.settledAmountPaise)
      : record.approvedAmountPaise
    data.settledAt = new Date()
  }
  if (body.status === 'UNDER_REVIEW' && isPreAuth) {
    return badRequest('UNDER_REVIEW applies to claims, not pre-auths')
  }

  if (record.status === nextStatus) {
    const amountDiffers =
      (data.approvedAmountPaise != null && record.approvedAmountPaise != null &&
        BigInt(data.approvedAmountPaise as bigint) !== BigInt(record.approvedAmountPaise)) ||
      (data.settledAmountPaise != null && record.settledAmountPaise != null &&
        BigInt(data.settledAmountPaise as bigint) !== BigInt(record.settledAmountPaise))
    if (amountDiffers) {
      return fail({ code: 'DECISION_CONFLICT', message: 'A different decision amount is already recorded for this record' }, 409)
    }
    return ok({ id: record.id, status: nextStatus, idempotent: true })
  }
  try {
    if (isPreAuth) assertPreAuthTransition(record.status, nextStatus)
    else assertClaimTransition(record.status, nextStatus)
  } catch (err) {
    if (err instanceof InsuranceTransitionError) {
      return fail({ code: err.code, message: err.message }, 409)
    }
    throw err
  }

  try {
    const claimed = isPreAuth
      ? await dbx.insurancePreAuth.updateMany({ where: { id: record.id, status: record.status }, data: { status: nextStatus, ...data } })
      : await dbx.insuranceClaim.updateMany({ where: { id: record.id, status: record.status }, data: { status: nextStatus, ...data } })
    if (claimed.count !== 1) {
      return fail({ code: 'DECISION_CONFLICT', message: 'Record changed concurrently; reload and retry' }, 409)
    }
    await dbx.insuranceStatusHistory.create({
      data: {
        entityType: body.entityType, entityId: record.id,
        fromStatus: record.status, toStatus: nextStatus,
        actorId: null, actorRole: 'INSURANCE_TPA', source: 'TPA_CALLBACK',
        note: body.queryText || body.rejectionReason || null,
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance schema not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: null, actorRole: 'INSURANCE_TPA',
      action: `INSURANCE_${body.entityType}_${nextStatus}`,
      resourceType: isPreAuth ? 'InsurancePreAuth' : 'InsuranceClaim',
      resourceId: record.id,
      metadata: JSON.stringify({ insurerRef: body.insurerRef, from: record.status, to: nextStatus }),
    },
  }).catch(() => undefined)

  return ok({ id: record.id, status: nextStatus })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
