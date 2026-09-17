import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// POST /api/v1/coupons/redeem — record a coupon redemption on order placement
// Body: { code, orderId, discountedAmount } → records redemption + increments
// usageCount. Should be called by the orders/create flow after the order is
// successfully placed.
async function handler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const code = (body.code || '').toString().trim().toUpperCase()
  const orderId = body.orderId
  const discountedAmount = parseFloat(body.discountedAmount || '0')

  if (!code) return badRequest('Coupon code is required')
  if (!orderId) return badRequest('orderId is required')

  const coupon = await db.coupon.findUnique({ where: { code } })
  if (!coupon) return badRequest('Coupon not found')

  const order = await db.order.findUnique({ where: { id: orderId } })
  if (!order) return badRequest('Order not found')

  // Idempotency: if this user already redeemed this coupon, return early
  const existingRedemption = await db.couponRedemption.findUnique({
    where: { couponId_userId: { couponId: coupon.id, userId: session.userId } },
  })
  if (existingRedemption) {
    return ok({ redemption: existingRedemption, idempotent: true })
  }

  // Atomic: create redemption + increment usageCount
  const redemption = await db.$transaction(async (tx) => {
    const r = await tx.couponRedemption.create({
      data: {
        couponId: coupon.id,
        userId: session.userId,
        orderId,
        discountedAmount,
      },
    })
    await tx.coupon.update({
      where: { id: coupon.id },
      data: { usageCount: { increment: 1 } },
    })
    return r
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'COUPON_REDEEMED',
      resourceType: 'Coupon',
      resourceId: coupon.id,
      metadata: JSON.stringify({ code, orderId, discountedAmount }),
    },
  })

  return ok({ redemption })
}

export const POST = withObservability({ name: 'coupons.redeem' }, handler)
