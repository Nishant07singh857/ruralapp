import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import {
  canRecordDecision, classifyApproval, validateApprovedAmount,
  assertPreAuthTransition, assertClaimTransition, InsuranceTransitionError,
  validateSettledAmount,
} from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const bodySchema = z.object({
  entityType: z.enum(['PREAUTH', 'CLAIM']),
  id: idSchema,
  decision: z.enum(['QUERIED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'SETTLED']),
  // The insurer/TPA reference for this decision — REQUIRED. An admin may
  // record an offline TPA decision (manual cashless desk), never invent
  // one: no reference, no decision.
  insurerRef: z.string().trim().min(1).max(256),
  approvedAmountPaise: z.number().int().min(0).max(1_000_000_000).optional(),
  settledAmountPaise: z.number().int().min(0).max(1_000_000_000).optional(),
  queryText: z.string().trim().max(2000).optional(),
  rejectionReason: z.string().trim().max(2000).optional(),
  note: z.string().trim().max(1000).optional(),
})

// POST /api/v1/insurance/admin/decision — record a TPA decision received
// offline (email/portal/phone) with its insurer reference. Audit-logged
// as ADMIN_MANUAL with the admin's id; approval label re-derived from
// amounts; state machine enforced.
async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'recording an insurance decision')
  if (mfaGate) return mfaGate
  if (!canRecordDecision('ADMIN_MANUAL')) {
    return fail({ code: 'FORBIDDEN', message: 'Decisions cannot be recorded from this source' }, 403)
  }

  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data
  const isPreAuth = body.entityType === 'PREAUTH'

  let record: any
  try {
    record = isPreAuth
      ? await dbx.insurancePreAuth.findUnique({ where: { id: body.id } })
      : await dbx.insuranceClaim.findUnique({ where: { id: body.id } })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!record) return notFound(isPreAuth ? 'Pre-auth not found' : 'Claim not found')

  const requestedPaise = Number(isPreAuth ? record.estimatedAmountPaise : record.claimedAmountPaise)
  let nextStatus: string = body.decision
  const data: Record<string, unknown> = {}

  if (['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'].includes(body.decision)) {
    if (body.approvedAmountPaise == null && body.decision !== 'REJECTED') {
      return badRequest('approvedAmountPaise is required for an approval decision')
    }
    const approved = body.decision === 'REJECTED' ? 0 : (body.approvedAmountPaise as number)
    const amountError = validateApprovedAmount(requestedPaise, approved)
    if (amountError) return badRequest(amountError)
    nextStatus = classifyApproval(requestedPaise, approved)
    data.approvedAmountPaise = BigInt(approved)
    data.decidedAt = new Date()
    data.decisionSource = 'ADMIN_MANUAL'
    if (nextStatus === 'REJECTED') {
      data.rejectionReason = body.rejectionReason ?? 'Rejected by insurer'
    }
  }
  if (body.decision === 'QUERIED') data.queryText = body.queryText ?? null
  if (body.decision === 'SETTLED') {
    if (isPreAuth) return badRequest('Pre-auths cannot be SETTLED; settlement applies to claims')
    const settledError = validateSettledAmount(record.approvedAmountPaise, body.settledAmountPaise)
    if (settledError) return badRequest(settledError, 'SETTLED_EXCEEDS_APPROVED')
    data.settledAmountPaise = body.settledAmountPaise != null
      ? BigInt(body.settledAmountPaise)
      : record.approvedAmountPaise
    data.settledAt = new Date()
  }
  if (body.decision === 'UNDER_REVIEW' && isPreAuth) {
    return badRequest('UNDER_REVIEW applies to claims, not pre-auths')
  }
  // Keep the insurer reference on the record if submission was manual too.
  if (isPreAuth && !record.insurerRef) data.insurerRef = body.insurerRef
  if (!isPreAuth && !record.insurerClaimRef) data.insurerClaimRef = body.insurerRef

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
        actorId: session.userId, actorRole: session.role, source: 'ADMIN_MANUAL',
        note: body.note || `Insurer ref ${body.insurerRef}`,
      },
    }).catch(() => undefined)
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: `INSURANCE_${body.entityType}_${nextStatus}_MANUAL`,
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
