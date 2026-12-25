import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, fail, roleGate } from '@/lib/api'
import { pendingDelegate, executeErasure, canPrivacyTransition, ErasureError } from '@/lib/data-rights'
import { adminMfaGate } from '@/lib/admin-mfa-gate'
import { countStoragePurgePending } from '@/lib/storage-purge'
import {
  CONFIRM_PHRASES, validateSensitiveAction, makerCheckerVerdict,
  evaluateLegalHold, LEGAL_HOLD_PLACED, LEGAL_HOLD_RELEASED,
  idempotencyMetadataNeedle,
} from '@/lib/admin-sensitive-action'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

const ADMIN = ['ADMIN', 'SUPER_ADMIN']

// GET /api/v1/admin/privacy — admin queue: erasure requests, grievances,
// AI human-review items. Each list is [] with schemaPending flagged until
// its model is migrated (never faked as empty-and-done).
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ADMIN)
  if (!gate.session) return gate.response
  const session = gate.session
  const [requests, grievances, reviews] = await Promise.all([
    pendingDelegate('dataRightsRequest'),
    pendingDelegate('grievance'),
    pendingDelegate('aiReviewItem'),
  ])
  const [erasure, grievance, aiReview] = await Promise.all([
    requests ? requests.findMany({ where: { status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'EXECUTING'] } }, orderBy: { createdAt: 'asc' }, take: 100 }) : [],
    grievances ? grievances.findMany({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'] } }, orderBy: { resolveBy: 'asc' }, take: 100 }) : [],
    reviews ? reviews.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 100 }) : [],
  ])
  // Storage-purge queue depth: erasure objects still owed deletion
  // (PENDING + DEAD). Visible here so a stuck purge is never hidden.
  const storagePurgePending = await countStoragePurgePending(db).catch(() => null)
  return ok({
    erasure, grievance, aiReview, storagePurgePending,
    schemaPending: { erasure: !requests, grievance: !grievances, aiReview: !reviews },
  })
}

const patchSchema = z.object({
  kind: z.enum(['erasure', 'grievance', 'ai-review']),
  id: z.string().min(1).max(100),
  action: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXECUTE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'ACCEPTED', 'CORRECTED', 'DISMISSED']),
  note: z.string().trim().max(2000).optional(),
  // EXECUTE-only sensitive-action fields (HIGH 21).
  confirmText: z.string().max(64).optional(),
  reason: z.string().max(500).optional(),
  idempotencyKey: z.string().max(128).optional(),
})

function invalidTransition(kind: string, from: string, action: string) {
  return fail(
    {
      code: 'INVALID_PRIVACY_TRANSITION',
      message: `Cannot move ${kind} from ${from} via ${action}. Terminal states (COMPLETED/REJECTED/CLOSED) cannot be reopened or re-executed.`,
    },
    409,
  )
}

// PATCH /api/v1/admin/privacy — act on a queue item. Every transition is
// checked against the state machine in lib/data-rights and applied with a
// conditional update (status must still match), so concurrent admins
// cannot double-execute or resurrect a terminal item. Erasure EXECUTE
// additionally requires a fresh MFA step-up and runs transactionally
// (claim + erase + complete in one DB transaction).
async function PATCHHandler(req: NextRequest) {
  const gate = await roleGate(req, ADMIN)
  if (!gate.session) return gate.response
  const session = gate.session
  const parsed = await parseBody(req, patchSchema)
  if (!parsed.ok) return parsed.response
  const { kind, id, action, note, confirmText, reason, idempotencyKey } = parsed.data

  if (kind === 'erasure') {
    const requests = await pendingDelegate('dataRightsRequest')
    if (!requests) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'DataRightsRequest model not migrated.' } }, { status: 503 })
    const existing = await requests.findUnique({ where: { id } })
    if (!existing) return notFound('Request not found')
    // EXECUTE is handled below (its claim inside executeErasure enforces
    // APPROVED, and same-key replay of a COMPLETED request must answer
    // idempotently instead of as an invalid transition).
    if (action === 'EXECUTE') {
      const mfaGate = adminMfaGate(session, 'executing a privacy erasure')
      if (mfaGate) return mfaGate
      // Typed confirmation + audit-logged reason + idempotency key.
      const sensitive = validateSensitiveAction(
        { confirmText, reason: reason ?? note, idempotencyKey },
        CONFIRM_PHRASES.erasureExecute,
      )
      if (!sensitive.ok) {
        return fail(
          { code: sensitive.code, message: sensitive.message, details: { expectedConfirmText: sensitive.expectedConfirmText } },
          400,
        )
      }
      // Idempotent replay of a completed execution with the same key.
      const prior = await db.auditLog.findFirst({
        where: {
          action: 'DPDP_ERASURE_EXECUTED', resourceType: 'Patient', resourceId: existing.patientId,
          metadata: { contains: idempotencyMetadataNeedle(sensitive.idempotencyKey) },
        },
        select: { id: true },
      })
      if (prior) return ok({ request: existing, idempotentReplay: true })
      // Maker-checker: the admin who APPROVED (reviewedBy) may not also
      // EXECUTE when a second active admin exists.
      const eligibleCheckers = await db.user.count({
        where: { role: { in: ADMIN }, active: true, id: { not: session.userId } },
      })
      const mc = makerCheckerVerdict({
        actorId: session.userId, makerId: existing.reviewedBy, eligibleCheckerCount: eligibleCheckers,
      })
      if (!mc.ok) return fail({ code: mc.code, message: mc.message }, 403)
      // Legal hold pre-check (re-checked inside the erasure transaction).
      const holdEvents = await db.auditLog.findMany({
        where: {
          action: { in: [LEGAL_HOLD_PLACED, LEGAL_HOLD_RELEASED] },
          OR: [
            { resourceType: 'Patient', resourceId: existing.patientId },
            { resourceType: 'DataRightsRequest', resourceId: id },
          ],
        },
        select: { action: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      })
      const hold = evaluateLegalHold(holdEvents)
      if (hold.held) {
        return fail(
          { code: 'ERASURE_LEGAL_HOLD', message: `Erasure is blocked by a legal hold placed ${hold.since ?? ''}.` },
          409,
        )
      }
      try {
        const result = await executeErasure(
          existing.patientId,
          { userId: session.userId, role: session.role },
          {
            requestId: id, reviewNote: note ?? sensitive.reason,
            reason: sensitive.reason, idempotencyKey: sensitive.idempotencyKey,
            makerChecker: mc.makerChecker,
          },
        )
        const updated = await requests.findUnique({ where: { id } })
        return ok({ request: updated, summary: result.summary, retainedLegal: result.retainedLegal, storagePurgePending: result.storagePurgePending, makerChecker: mc.makerChecker, singleAdminResidual: mc.singleAdminResidual })
      } catch (e) {
        if (e instanceof ErasureError) {
          // Honest failure: request stays APPROVED, nothing marked complete.
          const status = e.code === 'PATIENT_NOT_FOUND' ? 404 : 409
          return fail({ code: e.code, message: e.message }, status)
        }
        log.error({ msg: '[admin/privacy] erasure failed:', err: e })
        return fail(
          { code: 'ERASURE_FAILED', message: 'Erasure failed and was rolled back. The request remains APPROVED; investigate and retry.' },
          500,
        )
      }
    }
    if (!canPrivacyTransition('erasure', existing.status, action)) {
      return invalidTransition(kind, existing.status, action)
    }
    const claimed = await requests.updateMany({
      where: { id, status: existing.status },
      data: { status: action, reviewedBy: session.userId, reviewedAt: new Date(), reviewNote: note ?? null },
    })
    if (claimed.count !== 1) return invalidTransition(kind, existing.status, action)
    await db.auditLog.create({
      data: { actorId: session.userId, actorRole: session.role, action: `DPDP_ERASURE_${action}`, resourceType: 'DataRightsRequest', resourceId: id, metadata: JSON.stringify({ reason: reason ?? note ?? null }) },
    })
    return ok({ request: await requests.findUnique({ where: { id } }) })
  }

  if (kind === 'grievance') {
    const grievances = await pendingDelegate('grievance')
    if (!grievances) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'Grievance model not migrated.' } }, { status: 503 })
    const existing = await grievances.findUnique({ where: { id } })
    if (!existing) return notFound('Grievance not found')
    if (!canPrivacyTransition('grievance', existing.status, action)) {
      return invalidTransition(kind, existing.status, action)
    }
    const now = new Date()
    const claimed = await grievances.updateMany({
      where: { id, status: existing.status },
      data: {
        status: action, handledBy: session.userId,
        ...(action === 'ACKNOWLEDGED' && !existing.acknowledgedAt ? { acknowledgedAt: now } : {}),
        ...(action === 'RESOLVED' || action === 'CLOSED' ? { resolvedAt: now, resolution: note ?? existing.resolution ?? null } : {}),
      },
    })
    if (claimed.count !== 1) return invalidTransition(kind, existing.status, action)
    await db.auditLog.create({
      data: { actorId: session.userId, actorRole: session.role, action: `GRIEVANCE_${action}`, resourceType: 'Grievance', resourceId: id },
    })
    return ok({ grievance: await grievances.findUnique({ where: { id } }) })
  }

  // ai-review
  const reviews = await pendingDelegate('aiReviewItem')
  if (!reviews) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'AiReviewItem model not migrated.' } }, { status: 503 })
  const existing = await reviews.findUnique({ where: { id } })
  if (!existing) return notFound('Review item not found')
  if (!canPrivacyTransition('ai-review', existing.status, action)) {
    return invalidTransition(kind, existing.status, action)
  }
  const claimed = await reviews.updateMany({
    where: { id, status: existing.status },
    data: { status: action, reviewedBy: session.userId, reviewedAt: new Date(), reviewNote: note ?? null },
  })
  if (claimed.count !== 1) return invalidTransition(kind, existing.status, action)
  await db.auditLog.create({
    data: { actorId: session.userId, actorRole: session.role, action: `AI_REVIEW_${action}`, resourceType: 'AiReviewItem', resourceId: id },
  })
  return ok({ review: await reviews.findUnique({ where: { id } }) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
