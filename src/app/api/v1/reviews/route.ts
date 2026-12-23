import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireSession, paginate, sessionGate } from '@/lib/api'
import { dbx, isSchemaPendingError, recomputeTargetRating } from '@/lib/delivery-ops'
import {
  checkReviewEligibility,
  detectAbuseFlags,
  initialModerationStatus,
  bayesianAverage,
  rawAverage,
  reviewPriorFromEnv,
  REVIEW_TARGET_TYPES,
} from '@/lib/reviews'
import { z } from 'zod'
import { parseBody, parseQuery, booleanSchema, idSchema, intSchema, intStringSchema, longTextSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const postBodySchema = z.object({
  targetType: z.string().trim().max(100).nullable().optional(),
  targetId: z.union([z.literal(''), idSchema]).nullable().optional(),
  rating: intSchema.nullable().optional(),
  title: shortTextSchema.nullable().optional(),
  comment: longTextSchema.nullable().optional(),
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  appointmentId: z.union([z.literal(''), idSchema]).nullable().optional(),
  labOrderId: z.union([z.literal(''), idSchema]).nullable().optional(),
})

const getQuerySchema = z.object({
  targetType: z.string().trim().max(100).optional(),
  targetId: idSchema.optional(),
  orderId: idSchema.optional(),
  mine: booleanSchema.optional(),
  page: intStringSchema.optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/reviews — list reviews
// Query: targetType, targetId, orderId, page, mine (1 = only mine)
// Public listing returns only APPROVED, non-hidden reviews (verified
// reviews that passed abuse screening or admin moderation). When
// `mine=1`, returns the current user's own reviews in any state.
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const { targetType, targetId, orderId } = parsedQuery.data
  const mine = parsedQuery.data.mine === true
  const page = Math.max(1, parsedQuery.data.page || 1)
  const pageSize = 20

  const session = await requireSession(req)
  const isAdmin = !!session && ['ADMIN', 'SUPER_ADMIN'].includes(session.role)

  const where: Record<string, unknown> = {}
  if (targetType) where.targetType = targetType
  if (targetId) where.targetId = targetId
  if (orderId) where.orderId = orderId
  if (mine) {
    if (!session) return badRequest('Authentication required')
    where.userId = session.userId
  } else if (!isAdmin) {
    where.hidden = false
    where.moderationStatus = 'APPROVED'
  }

  let total: number
  let reviews: any[]
  try {
    total = await dbx.review.count({ where })
    reviews = await dbx.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    // Pre-migration: no moderationStatus column; hidden=false is the
    // legacy public filter.
    const legacyWhere = { ...where }
    delete legacyWhere.moderationStatus
    total = await db.review.count({ where: legacyWhere as any })
    reviews = await db.review.findMany({
      where: legacyWhere as any,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    })
  }

  // Aggregate for the target: raw average for display, bayesian
  // rankingScore for sorting (see src/lib/reviews.ts).
  let avgRating: number | null = null
  let rankingScore: number | null = null
  let ratingCount = 0
  if (targetType && targetId) {
    let sum = 0
    try {
      const agg = await dbx.review.aggregate({
        where: { targetType, targetId, hidden: false, moderationStatus: 'APPROVED' },
        _sum: { rating: true },
        _count: { _all: true },
      })
      sum = agg._sum.rating ?? 0
      ratingCount = agg._count._all ?? 0
    } catch (err) {
      if (!isSchemaPendingError(err)) throw err
      const agg = await db.review.aggregate({
        where: { targetType, targetId, hidden: false },
        _sum: { rating: true },
        _count: { _all: true },
      })
      sum = agg._sum.rating ?? 0
      ratingCount = agg._count._all ?? 0
    }
    avgRating = rawAverage(sum, ratingCount)
    rankingScore = bayesianAverage(sum, ratingCount, reviewPriorFromEnv())
  }

  const paged = paginate(reviews, page, pageSize)
  return ok({ ...paged, total, avgRating, rankingScore, ratingCount })
}

// POST /api/v1/reviews — create a VERIFIED review.
// Body: { targetType, targetId, rating (1-5), title?, comment?,
//         orderId? (PHARMACY/DELIVERY), appointmentId? (DOCTOR),
//         labOrderId? (LAB) }
// Only a patient reviewing their own delivered order / completed
// appointment / completed lab order, targeting exactly that
// transaction's counterparty. One review per transaction+target.
// Abuse-flagged reviews are held as PENDING_REVIEW for admin
// moderation and do not count toward ratings until approved.
async function POSTHandler(req: NextRequest) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const targetType = (body.targetType || '').toString()
  const targetId = (body.targetId || '').toString()
  if (!(REVIEW_TARGET_TYPES as readonly string[]).includes(targetType)) {
    return badRequest('Invalid targetType')
  }
  if (!targetId) return badRequest('targetId required')
  const rating = Number(body.rating)
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return badRequest('rating must be between 1 and 5')
  }
  const title = body.title ? String(body.title).slice(0, 120) : null
  const comment = body.comment ? String(body.comment).slice(0, 2000) : null

  const patient = session.patientId
    ? { id: session.patientId }
    : await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } })

  // Load the transaction facts the eligibility check needs. Lookups
  // are by id only; ownership/target checks happen in the pure lib so
  // a non-owner gets the same generic failure shape.
  const order = body.orderId
    ? await db.order.findUnique({
        where: { id: body.orderId },
        select: {
          id: true, patientId: true, pharmacyId: true, status: true,
          delivery: { select: { partnerId: true } },
        },
      })
    : null
  const appointment = body.appointmentId
    ? await db.appointment.findUnique({
        where: { id: body.appointmentId },
        select: { id: true, patientId: true, doctorId: true, status: true },
      })
    : null
  const labOrder = body.labOrderId
    ? await db.labOrder.findUnique({
        where: { id: body.labOrderId },
        select: { id: true, patientId: true, labId: true, status: true },
      })
    : null

  const eligibility = checkReviewEligibility({
    targetType,
    targetId,
    patientId: patient?.id ?? null,
    order: order
      ? {
          patientId: order.patientId,
          pharmacyId: order.pharmacyId,
          status: order.status,
          deliveryPartnerId: order.delivery?.partnerId ?? null,
        }
      : null,
    appointment,
    labOrder,
  })
  if (!eligibility.ok) return badRequest(eligibility.message || 'Not eligible to review', eligibility.code)

  // One review per transaction + target (DB @@unique backs this up
  // after migration; the check keeps a friendly error pre-migration).
  const txnWhere =
    targetType === 'DOCTOR'
      ? { appointmentId: body.appointmentId }
      : targetType === 'LAB'
        ? { labOrderId: body.labOrderId }
        : { orderId: body.orderId }
  let existing: { id: string } | null = null
  try {
    existing = await dbx.review.findFirst({
      where: { userId: session.userId, targetType, targetId, ...txnWhere },
      select: { id: true },
    })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    existing = await db.review.findFirst({
      where: { userId: session.userId, targetType, targetId, orderId: body.orderId || undefined },
      select: { id: true },
    })
  }
  if (existing) {
    return badRequest('You have already reviewed this order/appointment', 'REVIEW_EXISTS')
  }

  // Abuse screening against the user's last 24h + target's last hour.
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const [mineRecent, targetRecent] = await Promise.all([
    db.review.findMany({
      where: { userId: session.userId, createdAt: { gte: since24h } },
      select: { userId: true, targetType: true, targetId: true, rating: true, title: true, comment: true, createdAt: true },
      take: 50,
    }),
    db.review.findMany({
      where: { targetType, targetId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
      select: { userId: true, targetType: true, targetId: true, rating: true, title: true, comment: true, createdAt: true },
      take: 50,
    }),
  ])
  const flags = detectAbuseFlags(
    { userId: session.userId, targetType, targetId, rating, title, comment },
    [...mineRecent, ...targetRecent],
  )
  const moderationStatus = initialModerationStatus(flags)

  const baseData = {
    userId: session.userId,
    targetType,
    targetId,
    rating,
    title,
    comment,
    orderId: body.orderId || null,
    moderated: moderationStatus !== 'APPROVED',
    hidden: false,
  }
  let review: any
  try {
    review = await dbx.review.create({
      data: {
        ...baseData,
        appointmentId: body.appointmentId || null,
        labOrderId: body.labOrderId || null,
        verified: true,
        moderationStatus,
        flags: flags.length ? JSON.stringify(flags) : null,
      },
    })
  } catch (err) {
    if (!isSchemaPendingError(err)) {
      // Unique violation racing the check above.
      if ((err as { code?: string })?.code === 'P2002') {
        return badRequest('You have already reviewed this order/appointment', 'REVIEW_EXISTS')
      }
      throw err
    }
    // Pre-migration fallback: verified/moderation columns absent.
    // Flagged reviews are hidden until an admin unhides them, so they
    // still cannot pollute public lists or ratings.
    review = await db.review.create({
      data: { ...baseData, hidden: flags.length > 0 },
    })
  }

  if (moderationStatus === 'APPROVED') {
    await recomputeTargetRating(targetType, targetId).catch((err) =>
      log.error({ msg: '[reviews] rating recompute failed:', err: err }),
    )
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_CREATED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ targetType, targetId, rating, verified: true, moderationStatus, flags }),
    },
  }).catch(() => undefined)

  return ok({ review, moderationStatus, flags })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
