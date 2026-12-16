import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseQuery, idSchema, intStringSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getHandlerQuerySchema = z.object({
  pharmacyId: idSchema.optional(),
  cartTotalPaise: intStringSchema.optional(),
  cartTotal: intStringSchema.optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/coupons — list active PUBLIC coupons (no pharmacy-scoped ones
// unless the user passes ?pharmacyId=). Used to show coupon suggestions to
// patients on the cart view.
async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getHandlerQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const url = new URL(req.url)
  const pharmacyId = url.searchParams.get('pharmacyId')
  // Money is paise: cartTotalPaise (cartTotal kept as a paise alias).
  const cartTotalRaw = parseInt(url.searchParams.get('cartTotalPaise') || url.searchParams.get('cartTotal') || '0', 10)
  const cartTotal = BigInt(Number.isNaN(cartTotalRaw) || cartTotalRaw < 0 ? 0 : cartTotalRaw)

  const now = new Date()
  const where: any = {
    active: true,
    // Personal referral coupons are owner-bound and must never be listed
    // (listing would hand their codes to every patient).
    NOT: { category: 'REFERRAL' },
    validFrom: { lte: now },
    // AND (not OR) so the pharmacy scope below cannot overwrite validity.
    AND: [{ OR: [{ validUntil: null }, { validUntil: { gte: now } }] }],
  }

  // Scope: general coupons + (if pharmacyId given) pharmacy-specific ones
  if (pharmacyId) {
    where.AND.push({ OR: [{ pharmacyId: null }, { pharmacyId }] })
  } else {
    where.pharmacyId = null
  }

  const coupons = await db.coupon.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 })

  // Filter expired / exhausted in JS
  const visible = coupons.filter((c) => c.usageCount < c.usageLimit)

  return ok({
    items: visible.map((c) => ({
      id: c.id,
      code: c.code,
      description: c.description,
      type: c.type,
      value: c.value,
      maxDiscount: c.maxDiscount,
      minOrder: c.minOrder,
      validUntil: c.validUntil,
      category: c.category,
      pharmacyId: c.pharmacyId,
      usageCount: c.usageCount,
      usageLimit: c.usageLimit,
      // Hint at whether this coupon is applicable to the current cart
      applicable: cartTotal >= c.minOrder,
    })),
  })
}

export const GET = withObservability({ name: 'coupons.list' }, getHandler)
