import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/coupons — list active PUBLIC coupons (no pharmacy-scoped ones
// unless the user passes ?pharmacyId=). Used to show coupon suggestions to
// patients on the cart view.
async function getHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'FAMILY_MEMBER', 'PHARMACY_ADMIN', 'DOCTOR', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const url = new URL(req.url)
  const pharmacyId = url.searchParams.get('pharmacyId')
  const cartTotal = parseFloat(url.searchParams.get('cartTotal') || '0')

  const now = new Date()
  const where: any = {
    active: true,
    validFrom: { lte: now },
    OR: [{ validUntil: null }, { validUntil: { gte: now } }],
    usageCount: { lt: db.coupon.fields.usageLimit ? 0 : 0 }, // placeholder — overridden below
  }
  // Simpler: filter in JS to avoid SQLite expression limitations.
  delete where.usageCount

  // Scope: general coupons + (if pharmacyId given) pharmacy-specific ones
  if (pharmacyId) {
    where.OR = [{ pharmacyId: null }, { pharmacyId }]
  } else {
    where.pharmacyId = null
  }

  const coupons = await db.coupon.findMany({ where, orderBy: { createdAt: 'desc' } })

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
