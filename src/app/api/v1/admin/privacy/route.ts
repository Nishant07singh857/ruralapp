import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { pendingDelegate, executeErasure } from '@/lib/data-rights'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'

export const runtime = 'nodejs'

const ADMIN = ['ADMIN', 'SUPER_ADMIN']

// GET /api/v1/admin/privacy — minimal admin queue: erasure requests,
// grievances, AI human-review items. Each list is [] with schemaPending
// flagged until its model is migrated (never faked as empty-and-done).
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ADMIN)
  if (!session) return badRequest('Admin access required')
  const [requests, grievances, reviews] = await Promise.all([
    pendingDelegate('dataRightsRequest'),
    pendingDelegate('grievance'),
    pendingDelegate('aiReviewItem'),
  ])
  const [erasure, grievance, aiReview] = await Promise.all([
    requests ? requests.findMany({ where: { status: { in: ['PENDING', 'UNDER_REVIEW', 'APPROVED'] } }, orderBy: { createdAt: 'asc' }, take: 100 }) : [],
    grievances ? grievances.findMany({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'] } }, orderBy: { resolveBy: 'asc' }, take: 100 }) : [],
    reviews ? reviews.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 100 }) : [],
  ])
  return ok({
    erasure, grievance, aiReview,
    schemaPending: { erasure: !requests, grievance: !grievances, aiReview: !reviews },
  })
}

const patchSchema = z.object({
  kind: z.enum(['erasure', 'grievance', 'ai-review']),
  id: z.string().min(1).max(100),
  action: z.enum(['UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXECUTE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'ACCEPTED', 'CORRECTED', 'DISMISSED']),
  note: z.string().trim().max(2000).optional(),
})

// PATCH /api/v1/admin/privacy — act on a queue item. Erasure EXECUTE runs
// the anonymise/delete workflow (legal-retention exceptions documented in
// src/lib/data-rights.ts) and stamps completion; it requires APPROVED first.
export async function PATCH(req: NextRequest) {
  const session = await requireRole(req, ADMIN)
  if (!session) return badRequest('Admin access required')
  const parsed = await parseBody(req, patchSchema)
  if (!parsed.ok) return parsed.response
  const { kind, id, action, note } = parsed.data

  if (kind === 'erasure') {
    const requests = await pendingDelegate('dataRightsRequest')
    if (!requests) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'DataRightsRequest model not migrated.' } }, { status: 503 })
    const existing = await requests.findUnique({ where: { id } })
    if (!existing) return notFound('Request not found')
    if (action === 'EXECUTE') {
      if (existing.status !== 'APPROVED') return badRequest('Erasure must be APPROVED before EXECUTE')
      const summary = await executeErasure(existing.patientId, { userId: session.userId, role: session.role })
      const updated = await requests.update({
        where: { id },
        data: { status: 'COMPLETED', completedAt: new Date(), reviewedBy: session.userId, reviewNote: note ?? null, resultSummary: JSON.stringify(summary) },
      })
      return ok({ request: updated, summary })
    }
    if (!['UNDER_REVIEW', 'APPROVED', 'REJECTED'].includes(action)) return badRequest('Invalid erasure action')
    const updated = await requests.update({
      where: { id },
      data: { status: action, reviewedBy: session.userId, reviewedAt: new Date(), reviewNote: note ?? null },
    })
    await db.auditLog.create({
      data: { actorId: session.userId, actorRole: session.role, action: `DPDP_ERASURE_${action}`, resourceType: 'DataRightsRequest', resourceId: id },
    })
    return ok({ request: updated })
  }

  if (kind === 'grievance') {
    const grievances = await pendingDelegate('grievance')
    if (!grievances) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'Grievance model not migrated.' } }, { status: 503 })
    const existing = await grievances.findUnique({ where: { id } })
    if (!existing) return notFound('Grievance not found')
    if (!['ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].includes(action)) return badRequest('Invalid grievance action')
    const now = new Date()
    const updated = await grievances.update({
      where: { id },
      data: {
        status: action, handledBy: session.userId,
        ...(action === 'ACKNOWLEDGED' && !existing.acknowledgedAt ? { acknowledgedAt: now } : {}),
        ...(action === 'RESOLVED' || action === 'CLOSED' ? { resolvedAt: now, resolution: note ?? existing.resolution ?? null } : {}),
      },
    })
    await db.auditLog.create({
      data: { actorId: session.userId, actorRole: session.role, action: `GRIEVANCE_${action}`, resourceType: 'Grievance', resourceId: id },
    })
    return ok({ grievance: updated })
  }

  // ai-review
  const reviews = await pendingDelegate('aiReviewItem')
  if (!reviews) return NextResponse.json({ success: false, error: { code: 'DPDP_SCHEMA_PENDING', message: 'AiReviewItem model not migrated.' } }, { status: 503 })
  const existing = await reviews.findUnique({ where: { id } })
  if (!existing) return notFound('Review item not found')
  if (!['ACCEPTED', 'CORRECTED', 'DISMISSED'].includes(action)) return badRequest('Invalid review action')
  const updated = await reviews.update({
    where: { id },
    data: { status: action, reviewedBy: session.userId, reviewedAt: new Date(), reviewNote: note ?? null },
  })
  await db.auditLog.create({
    data: { actorId: session.userId, actorRole: session.role, action: `AI_REVIEW_${action}`, resourceType: 'AiReviewItem', resourceId: id },
  })
  return ok({ review: updated })
}
