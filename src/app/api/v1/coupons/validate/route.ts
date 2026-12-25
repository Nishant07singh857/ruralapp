import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { formatINR, percentOfPaise } from '@/lib/money'
import { z } from 'zod'
import { parseBody, idSchema, paiseSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { checkoutFeesFromEnv, deliveryFeeForOrderPaise } from '@/lib/checkout-fees'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  code: shortTextSchema.nullable().optional(),
  cartTotalPaise: paiseSchema.nullable().optional(),
  cartTotal: scalarSchema.nullable().optional(),
  pharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'


// POST /api/v1/coupons/validate
// Body: { code, cartTotalPaise, pharmacyId? } — cartTotal is accepted as a
// legacy alias and is ALSO paise now. All money in/out is paise:
// Coupon FLAT value / maxDiscount / minOrder are paise, PERCENTAGE value
// is percent-points. Returns { valid, discountAmountPaise, message }.
async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const code = (body.code || '').toString().trim().toUpperCase()
  const cartTotalRaw = body.cartTotalPaise ?? body.cartTotal ?? 0
  const pharmacyId = body.pharmacyId || null

  if (!code) return badRequest('Coupon code is required')
  if (!Number.isSafeInteger(cartTotalRaw) || cartTotalRaw < 0) {
    return badRequest('Invalid cartTotalPaise (integer paise required)')
  }
  const cartTotal = BigInt(cartTotalRaw)
  const invalid = (message: string) =>
    ok({ valid: false, discountAmountPaise: 0, discountAmount: 0, message })

  const coupon = await db.coupon.findUnique({
    where: { code },
    include: { redemptions: true },
  })
  if (!coupon || !coupon.active) return invalid('Invalid or expired coupon')

  const now = new Date()
  if (coupon.validFrom && coupon.validFrom > now) return invalid('Coupon not yet active')
  if (coupon.validUntil && coupon.validUntil < now) return invalid('Coupon has expired')
  if (coupon.usageCount >= coupon.usageLimit) return invalid('Coupon usage limit reached')

  const userRedemptions = coupon.redemptions.filter((r: any) => r.userId === session.userId)
  if (userRedemptions.length >= coupon.perUserLimit) {
    return invalid('You have already used this coupon')
  }
  if (cartTotal < coupon.minOrder) {
    return invalid(`Minimum order of ${formatINR(coupon.minOrder)} required`)
  }
  // Pharmacy scope is strict: a pharmacy-scoped coupon is invalid without
  // that exact pharmacy (omitting pharmacyId must not bypass the scope).
  if (coupon.pharmacyId && coupon.pharmacyId !== pharmacyId) {
    return invalid('Coupon not valid for this pharmacy')
  }
  // Personal referral coupons are owner-bound (marker set at creation in
  // referrals POST; legacy predictable REFERRAL-<suffix> coupons have no
  // marker and fail closed).
  if (coupon.category === 'REFERRAL') {
    const owner = /\[owner:([^\]]+)\]/.exec(coupon.description ?? '')?.[1]
    if (!owner || owner !== session.userId) return invalid('Coupon not valid for this account')
  }
  if (coupon.category === 'NEW_USER') {
    const previousOrders = await db.order.count({
      where: {
        patient: { userId: session.userId },
        status: { in: ['DELIVERED', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] },
      },
    })
    if (previousOrders > 0) return invalid('Coupon only valid on your first order')
  }

  let discountAmount: bigint
  if (coupon.type === 'PERCENTAGE') {
    discountAmount = percentOfPaise(cartTotal, Number(coupon.value))
    if (coupon.maxDiscount != null && discountAmount > coupon.maxDiscount) {
      discountAmount = coupon.maxDiscount
    }
  } else if (coupon.type === 'FLAT') {
    discountAmount = coupon.value < cartTotal ? coupon.value : cartTotal
  } else if (coupon.type === 'FREE_DELIVERY') {
    // Waives the actual configured delivery fee for this cart total
    // (0 when the free-delivery threshold already waived it).
    discountAmount = deliveryFeeForOrderPaise(checkoutFeesFromEnv(), 'DELIVERY', cartTotal)
  } else {
    return invalid('Unknown coupon type')
  }
  if (discountAmount > cartTotal && coupon.type !== 'FREE_DELIVERY') {
    discountAmount = cartTotal
  }

  const description =
    coupon.type === 'PERCENTAGE'
      ? `${coupon.value}% off${coupon.maxDiscount != null ? ` (up to ${formatINR(coupon.maxDiscount)})` : ''}`
      : coupon.type === 'FLAT'
        ? `${formatINR(coupon.value)} off`
        : 'Free delivery'

  return ok({
    valid: true,
    discountAmountPaise: Number(discountAmount),
    discountAmount: Number(discountAmount), // paise (legacy field name)
    message: 'Coupon applied successfully',
    coupon: {
      id: coupon.id,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      description,
      minOrder: coupon.minOrder,
      maxDiscount: coupon.maxDiscount,
      category: coupon.category,
    },
  })
}

export const POST = withObservability({ name: 'coupons.validate' }, handler)
