import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/reviews/[id] — review detail
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  const { id } = await ctx.params
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')
  // Hidden reviews visible only to owner or admin
  if (review.hidden && (!session || (session.userId !== review.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)))) {
    return notFound('Review not found')
  }
  return ok({ review })
}

// PATCH /api/v1/reviews/[id] — moderate (admin only)
// Body: { hidden?, moderated? }
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const { id } = await ctx.params
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')

  const body = await req.json().catch(() => ({} as any))
  const data: any = {}
  if (typeof body.hidden === 'boolean') data.hidden = body.hidden
  if (typeof body.moderated === 'boolean') data.moderated = body.moderated
  if (Object.keys(data).length === 0) return badRequest('Nothing to update')

  const updated = await db.review.update({ where: { id }, data })

  // If hidden status changed, recompute the target's avg rating
  if (typeof body.hidden === 'boolean' && ['PHARMACY', 'DOCTOR', 'LAB'].includes(review.targetType)) {
    const agg = await db.review.aggregate({
      where: { targetType: review.targetType, targetId: review.targetId, hidden: false },
      _avg: { rating: true },
    })
    const avg = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0
    if (review.targetType === 'PHARMACY') await db.pharmacy.update({ where: { id: review.targetId }, data: { rating: avg } })
    if (review.targetType === 'DOCTOR') await db.doctor.update({ where: { id: review.targetId }, data: { rating: avg } })
    if (review.targetType === 'LAB') await db.lab.update({ where: { id: review.targetId }, data: { rating: avg } })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_MODERATED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ hidden: data.hidden, moderated: data.moderated }),
    },
  })

  return ok({ review: updated })
}

// DELETE /api/v1/reviews/[id] — owner only
export async function DELETE(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')
  const { id } = await ctx.params
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')
  if (review.userId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return badRequest('You can only delete your own reviews')
  }

  await db.review.delete({ where: { id } })

  // Recompute target avg
  if (['PHARMACY', 'DOCTOR', 'LAB'].includes(review.targetType)) {
    const agg = await db.review.aggregate({
      where: { targetType: review.targetType, targetId: review.targetId, hidden: false },
      _avg: { rating: true },
    })
    const avg = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0
    if (review.targetType === 'PHARMACY') await db.pharmacy.update({ where: { id: review.targetId }, data: { rating: avg } })
    if (review.targetType === 'DOCTOR') await db.doctor.update({ where: { id: review.targetId }, data: { rating: avg } })
    if (review.targetType === 'LAB') await db.lab.update({ where: { id: review.targetId }, data: { rating: avg } })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_DELETED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ targetType: review.targetType, targetId: review.targetId }),
    },
  })

  return ok({ deleted: true })
}
