import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// POST /api/v1/coupons/validate — validate a coupon for the current cart
// Body: { code, cartTotal, pharmacyId? } → returns { valid, discountAmount, message, coupon? }
// NOTE: This does NOT record a redemption — call /coupons/redeem after the
// order is placed.
async function handler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const code = (body.code || '').toString().trim().toUpperCase()
  const cartTotal = parseFloat(body.cartTotal || '0')
  const pharmacyId = body.pharmacyId || null

  if (!code) return badRequest('Coupon code is required')
  if (Number.isNaN(cartTotal) || cartTotal < 0) return badRequest('Invalid cartTotal')

  const coupon = await db.coupon.findUnique({
    where: { code },
    include: { redemptions: true },
  })

  if (!coupon || !coupon.active) {
    return ok({ valid: false, discountAmount: 0, message: 'Invalid or expired coupon' })
  }

  const now = new Date()
  if (coupon.validFrom && coupon.validFrom > now) {
    return ok({ valid: false, discountAmount: 0, message: 'Coupon not yet active' })
  }
  if (coupon.validUntil && coupon.validUntil < now) {
    return ok({ valid: false, discountAmount: 0, message: 'Coupon has expired' })
  }

  if (coupon.usageCount >= coupon.usageLimit) {
    return ok({ valid: false, discountAmount: 0, message: 'Coupon usage limit reached' })
  }

  // Per-user limit check
  const userRedemptions = coupon.redemptions.filter((r) => r.userId === session.userId)
  if (userRedemptions.length >= coupon.perUserLimit) {
    return ok({ valid: false, discountAmount: 0, message: 'You have already used this coupon' })
  }

  // Minimum order check
  if (cartTotal < coupon.minOrder) {
    return ok({
      valid: false,
      discountAmount: 0,
      message: `Minimum order of ₹${coupon.minOrder} required`,
    })
  }

  // Pharmacy scope check
  if (coupon.pharmacyId && pharmacyId && coupon.pharmacyId !== pharmacyId) {
    return ok({
      valid: false,
      discountAmount: 0,
      message: 'Coupon not valid for this pharmacy',
    })
  }

  // NEW_USER category: only valid if the user has never placed a successful order
  if (coupon.category === 'NEW_USER') {
    const previousOrders = await db.order.count({
      where: { patient: { userId: session.userId }, status: { in: ['DELIVERED', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] } },
    })
    if (previousOrders > 0) {
      return ok({ valid: false, discountAmount: 0, message: 'Coupon only valid on your first order' })
    }
  }

  // Compute discount
  let discountAmount = 0
  if (coupon.type === 'PERCENTAGE') {
    discountAmount = Math.round((cartTotal * coupon.value) / 100 * 100) / 100
    if (coupon.maxDiscount && discountAmount > coupon.maxDiscount) {
      discountAmount = coupon.maxDiscount
    }
  } else if (coupon.type === 'FLAT') {
    discountAmount = Math.min(coupon.value, cartTotal)
  } else if (coupon.type === 'FREE_DELIVERY') {
    // Free delivery coupons discount the delivery fee (assume ₹30 flat for demo)
    discountAmount = 30
  } else {
    return ok({ valid: false, discountAmount: 0, message: 'Unknown coupon type' })
  }

  // Cap discount to cart total (no negative totals)
  discountAmount = Math.min(discountAmount, cartTotal)

  const description =
    coupon.type === 'PERCENTAGE'
      ? `${coupon.value}% off (up to ₹${coupon.maxDiscount ?? '∞'})`
      : coupon.type === 'FLAT'
      ? `₹${coupon.value} off`
      : 'Free delivery'

  return ok({
    valid: true,
    discountAmount,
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
