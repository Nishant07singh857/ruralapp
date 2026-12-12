import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, idSchema, shortTextSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  code: shortTextSchema.nullable().optional(),
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/coupons/redeem — Body: { code, orderId }
// Records a redemption for the patient's OWN order. The discounted amount
// is taken from the DB order (paise), never from the client. Order
// creation already records redemptions atomically; this endpoint is the
// idempotent backfill path.
async function handler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const code = (body.code || '').toString().trim().toUpperCase()
  const orderId = body.orderId
  if (!code) return badRequest('Coupon code is required')
  if (!orderId) return badRequest('orderId is required')

  const coupon = await db.coupon.findUnique({ where: { code } })
  if (!coupon) return badRequest('Coupon not found')

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { patient: { select: { userId: true } } },
  })
  if (!order) return notFound('Order not found')
  if (session.role !== 'ADMIN' && order.patient?.userId !== session.userId) {
    return notFound('Order not found')
  }
  if (order.discountAmount <= 0n) return badRequest('Order has no coupon discount')

  const existingRedemption = await db.couponRedemption.findUnique({
    where: { couponId_userId: { couponId: coupon.id, userId: session.userId } },
  })
  if (existingRedemption) {
    return ok({ redemption: existingRedemption, idempotent: true })
  }

  const redemption = await db.$transaction(async (tx: any) => {
    const bumped = await tx.coupon.updateMany({
      where: { id: coupon.id, usageCount: { lt: coupon.usageLimit } },
      data: { usageCount: { increment: 1 } },
    })
    if (bumped.count !== 1) throw new Error('COUPON_EXHAUSTED')
    return tx.couponRedemption.create({
      data: {
        couponId: coupon.id,
        userId: session.userId,
        orderId,
        discountedAmount: order.discountAmount, // paise, server-authoritative
      },
    })
  }).catch((e: any) => {
    if (e?.message === 'COUPON_EXHAUSTED') return null
    throw e
  })
  if (!redemption) return badRequest('Coupon usage limit reached')

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'COUPON_REDEEMED',
      resourceType: 'Coupon',
      resourceId: coupon.id,
      metadata: JSON.stringify({ code, orderId, discountPaise: Number(order.discountAmount) }),
    },
  })

  return ok({ redemption })
}

export const POST = withObservability({ name: 'coupons.redeem' }, handler)
