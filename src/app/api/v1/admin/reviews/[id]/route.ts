import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { dbx, isSchemaPendingError, recomputeTargetRating } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'

const bodySchema = z.object({
  action: z.enum(['APPROVE', 'HIDE', 'REJECT', 'UNHIDE']),
})
const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'

// PATCH /api/v1/admin/reviews/[id]  Body: { action }
// APPROVE: publish (moderationStatus=APPROVED, hidden=false)
// HIDE:    moderationStatus=HIDDEN, hidden=true
// REJECT:  moderationStatus=REJECTED, hidden=true (abuse/spam)
// UNHIDE:  back to APPROVED.
// Target rating is recomputed after every action.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const parsedBody = await parseBody(req, bodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const { id } = parsedParams.data
  const { action } = parsedBody.data

  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')

  const moderationStatus =
    action === 'APPROVE' || action === 'UNHIDE'
      ? 'APPROVED'
      : action === 'HIDE'
        ? 'HIDDEN'
        : 'REJECTED'
  const hidden = moderationStatus !== 'APPROVED'

  let updated: any
  try {
    updated = await dbx.review.update({
      where: { id },
      data: {
        moderationStatus,
        hidden,
        moderated: true,
        moderatedBy: session.userId,
        moderatedAt: new Date(),
      },
    })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    updated = await db.review.update({
      where: { id },
      data: { hidden, moderated: true },
    })
  }

  await recomputeTargetRating(review.targetType, review.targetId).catch((err) =>
    console.error('[admin.reviews] rating recompute failed:', err),
  )
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `REVIEW_${action}`,
      resourceType: 'Review',
      resourceId: id,
      metadata: JSON.stringify({ targetType: review.targetType, targetId: review.targetId, moderationStatus }),
    },
  }).catch(() => undefined)

  return ok({ review: updated })
}
