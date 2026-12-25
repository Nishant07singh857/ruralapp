import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, idSchema, shortTextSchema } from '@/lib/validation'
import { percentOfPaise } from '@/lib/money'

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
  const gate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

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

  // Full validity re-check at redeem time (validate-time checks are not
  // authority): active, window, pharmacy scope, minimum order, owner
  // binding for personal referral coupons, and the recorded discount must
  // be exactly what THIS coupon computes for this order — otherwise any
  // discounted order could burn/steal an unrelated coupon.
  const now = new Date()
  if (!coupon.active) return badRequest('Coupon is not active', 'COUPON_INACTIVE')
  if (coupon.validFrom && coupon.validFrom > now) return badRequest('Coupon not yet active', 'COUPON_NOT_YET_ACTIVE')
  if (coupon.validUntil && coupon.validUntil < now) return badRequest('Coupon has expired', 'COUPON_EXPIRED')
  if (coupon.pharmacyId && coupon.pharmacyId !== order.pharmacyId) {
    return badRequest('Coupon not valid for this pharmacy', 'COUPON_PHARMACY_SCOPE')
  }
  if (coupon.category === 'REFERRAL') {
    const owner = /\[owner:([^\]]+)\]/.exec(coupon.description ?? '')?.[1]
    if (!owner || owner !== order.patient?.userId) {
      return badRequest('Coupon not valid for this account', 'COUPON_OWNER_MISMATCH')
    }
  }
  if (order.medicineTotal < coupon.minOrder) {
    return badRequest('Order does not meet the coupon minimum', 'COUPON_MIN_ORDER')
  }
  let expectedDiscount: bigint
  if (coupon.type === 'PERCENTAGE') {
    expectedDiscount = percentOfPaise(order.medicineTotal, Number(coupon.value))
    if (coupon.maxDiscount != null && expectedDiscount > coupon.maxDiscount) {
      expectedDiscount = coupon.maxDiscount
    }
  } else if (coupon.type === 'FLAT') {
    expectedDiscount = coupon.value < order.medicineTotal ? coupon.value : order.medicineTotal
  } else if (coupon.type === 'FREE_DELIVERY') {
    // Waives the delivery fee actually charged on this order.
    expectedDiscount = BigInt(order.deliveryFee ?? 0)
  } else {
    return badRequest('Unknown coupon type')
  }
  if (expectedDiscount > order.medicineTotal && coupon.type !== 'FREE_DELIVERY') {
    expectedDiscount = order.medicineTotal
  }
  if (expectedDiscount !== order.discountAmount) {
    return badRequest('Order discount does not match this coupon', 'COUPON_DISCOUNT_MISMATCH')
  }

  // Order-use limit: one redemption per order, ever. Same coupon+user+order
  // is an idempotent replay; anything else on this order is a conflict.
  const orderRedemption = await db.couponRedemption.findFirst({ where: { orderId } })
  if (orderRedemption) {
    if (orderRedemption.couponId === coupon.id && orderRedemption.userId === session.userId) {
      return ok({ redemption: orderRedemption, idempotent: true })
    }
    return badRequest('This order has already redeemed a coupon', 'COUPON_ORDER_ALREADY_REDEEMED')
  }
  const userRedemptions = await db.couponRedemption.count({
    where: { couponId: coupon.id, userId: session.userId },
  })
  if (userRedemptions >= coupon.perUserLimit) {
    return badRequest('You have already used this coupon', 'COUPON_PER_USER_LIMIT')
  }
  if (coupon.usageCount >= coupon.usageLimit) {
    return badRequest('Coupon usage limit reached', 'COUPON_EXHAUSTED')
  }

  const redemption = await db.$transaction(async (tx: any) => {
    // Atomic claim: validity + usage limit re-checked in the UPDATE itself,
    // so concurrent redeems cannot both pass a stale read.
    const bumped = await tx.coupon.updateMany({
      where: {
        id: coupon.id,
        active: true,
        usageCount: { lt: coupon.usageLimit },
        validFrom: { lte: now },
        OR: [{ validUntil: null }, { validUntil: { gte: now } }],
      },
      data: { usageCount: { increment: 1 } },
    })
    if (bumped.count !== 1) throw new Error('COUPON_EXHAUSTED')
    // Re-check order-use inside the transaction.
    const raced = await tx.couponRedemption.findFirst({ where: { orderId } })
    if (raced) throw new Error('COUPON_ORDER_ALREADY_REDEEMED')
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
    if (e?.message === 'COUPON_ORDER_ALREADY_REDEEMED') return 'ORDER_USED' as const
    if (e?.code === 'P2002') return 'ORDER_USED' as const // unique coupon+user
    throw e
  })
  if (!redemption) return badRequest('Coupon usage limit reached', 'COUPON_EXHAUSTED')
  if (redemption === 'ORDER_USED') {
    return badRequest('This order or account has already redeemed this coupon', 'COUPON_ORDER_ALREADY_REDEEMED')
  }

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
