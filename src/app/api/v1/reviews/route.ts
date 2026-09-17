import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireSession, requireRole, paginate } from '@/lib/api'

export const runtime = 'nodejs'

const TARGET_TYPES = ['PHARMACY', 'DOCTOR', 'DELIVERY', 'LAB']

// GET /api/v1/reviews — list reviews
// Query: targetType, targetId, page, mine (1 = only mine)
// Public listing returns only visible (not hidden) reviews.
// When `mine=1`, returns the current user's own reviews (incl. hidden).
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const targetType = url.searchParams.get('targetType')
  const targetId = url.searchParams.get('targetId')
  const mine = url.searchParams.get('mine') === '1'
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1)
  const pageSize = 20

  const session = await requireSession(req)

  const where: any = {}
  if (targetType) where.targetType = targetType
  if (targetId) where.targetId = targetId
  if (mine) {
    if (!session) return badRequest('Authentication required')
    where.userId = session.userId
  } else {
    // Public listing — hide moderated/hidden reviews unless admin
    if (!session || !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
      where.hidden = false
    }
  }

  const total = await db.review.count({ where })
  const reviews = await db.review.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
  })

  // Compute average rating (visible reviews only) for the target, if asked
  let avgRating: number | null = null
  let ratingCount = 0
  if (targetType && targetId) {
    const agg = await db.review.aggregate({
      where: { targetType, targetId, hidden: false },
      _avg: { rating: true },
      _count: { _all: true },
    })
    avgRating = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : null
    ratingCount = agg._count._all
  }

  const paged = paginate(reviews, page, pageSize)
  return ok({ ...paged, avgRating, ratingCount })
}

// POST /api/v1/reviews — create a review
// Body: { targetType, targetId, rating (1-5), title?, comment?, orderId? }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { targetType, targetId, rating, title, comment, orderId } = body || {}
  if (!TARGET_TYPES.includes(targetType)) return badRequest('Invalid targetType')
  if (!targetId || typeof targetId !== 'string') return badRequest('targetId required')
  const r = parseInt(String(rating), 10)
  if (Number.isNaN(r) || r < 1 || r > 5) return badRequest('rating must be between 1 and 5')

  // Validate target existence
  if (targetType === 'PHARMACY') {
    const p = await db.pharmacy.findUnique({ where: { id: targetId }, select: { id: true } })
    if (!p) return badRequest('Pharmacy not found')
  } else if (targetType === 'DOCTOR') {
    const d = await db.doctor.findUnique({ where: { id: targetId }, select: { id: true } })
    if (!d) return badRequest('Doctor not found')
  } else if (targetType === 'LAB') {
    const l = await db.lab.findUnique({ where: { id: targetId }, select: { id: true } })
    if (!l) return badRequest('Lab not found')
  }
  // DELIVERY targetId can be free-form (we don't validate a separate model)

  // Prevent duplicate review for the same target by the same user (optional — one review per target per user)
  const existing = await db.review.findFirst({
    where: { userId: session.userId, targetType, targetId },
    select: { id: true },
  })
  if (existing) return badRequest('You have already reviewed this. Please edit your existing review.')

  const review = await db.review.create({
    data: {
      userId: session.userId,
      targetType,
      targetId,
      rating: r,
      title: title ? String(title).slice(0, 120) : null,
      comment: comment ? String(comment).slice(0, 2000) : null,
      orderId: orderId || null,
      moderated: false,
      hidden: false,
    },
  })

  // Update target's average rating (only for PHARMACY / DOCTOR / LAB where we keep a denormalized rating)
  if (targetType === 'PHARMACY' || targetType === 'DOCTOR' || targetType === 'LAB') {
    const agg = await db.review.aggregate({
      where: { targetType, targetId, hidden: false },
      _avg: { rating: true },
    })
    const avg = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0
    if (targetType === 'PHARMACY') await db.pharmacy.update({ where: { id: targetId }, data: { rating: avg } })
    if (targetType === 'DOCTOR') await db.doctor.update({ where: { id: targetId }, data: { rating: avg } })
    if (targetType === 'LAB') await db.lab.update({ where: { id: targetId }, data: { rating: avg } })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_CREATED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ targetType, targetId, rating: r }),
    },
  })

  return ok({ review })
}
