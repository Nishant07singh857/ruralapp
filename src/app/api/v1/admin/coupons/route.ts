import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/admin/coupons — list ALL coupons (admin only)
async function getHandler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const coupons = await db.coupon.findMany({
    include: {
      _count: { select: { redemptions: true } },
    },
    orderBy: { createdAt: 'desc' },
  })

  return ok({
    items: coupons.map((c) => ({
      id: c.id,
      code: c.code,
      description: c.description,
      type: c.type,
      value: c.value,
      maxDiscount: c.maxDiscount,
      minOrder: c.minOrder,
      validFrom: c.validFrom,
      validUntil: c.validUntil,
      usageLimit: c.usageLimit,
      usageCount: c.usageCount,
      perUserLimit: c.perUserLimit,
      active: c.active,
      pharmacyId: c.pharmacyId,
      category: c.category,
      redemptions: c._count.redemptions,
      createdAt: c.createdAt,
    })),
    total: coupons.length,
  })
}

// POST /api/v1/admin/coupons — create a new coupon
async function postHandler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const body = await req.json().catch(() => ({} as any))
  const code = (body.code || '').toString().trim().toUpperCase()
  const type = body.type // PERCENTAGE | FLAT | FREE_DELIVERY
  const value = parseFloat(body.value || '0')
  const maxDiscount = body.maxDiscount != null && body.maxDiscount !== '' ? parseFloat(body.maxDiscount) : null
  const minOrder = parseFloat(body.minOrder || '0')
  const validFrom = body.validFrom ? new Date(body.validFrom) : new Date()
  const validUntil = body.validUntil ? new Date(body.validUntil) : null
  const usageLimit = parseInt(body.usageLimit || '100', 10)
  const perUserLimit = parseInt(body.perUserLimit || '1', 10)
  const pharmacyId = body.pharmacyId || null
  const category = body.category || 'GENERAL'
  const description = body.description || null
  const active = body.active !== false // default true

  if (!code) return badRequest('Coupon code is required')
  if (!['PERCENTAGE', 'FLAT', 'FREE_DELIVERY'].includes(type)) return badRequest('Invalid coupon type')
  if (type !== 'FREE_DELIVERY' && (Number.isNaN(value) || value <= 0)) return badRequest('Value must be > 0')
  if (Number.isNaN(minOrder) || minOrder < 0) return badRequest('Invalid minOrder')
  if (Number.isNaN(usageLimit) || usageLimit < 1) return badRequest('Invalid usageLimit')

  const existing = await db.coupon.findUnique({ where: { code } })
  if (existing) return badRequest('Coupon code already exists')

  const coupon = await db.coupon.create({
    data: {
      code,
      description,
      type,
      value: type === 'FREE_DELIVERY' ? 0 : value,
      maxDiscount,
      minOrder,
      validFrom,
      validUntil,
      usageLimit,
      perUserLimit,
      pharmacyId,
      category,
      active,
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'COUPON_CREATED',
      resourceType: 'Coupon',
      resourceId: coupon.id,
      metadata: JSON.stringify({ code, type, value }),
    },
  })

  return ok({ coupon })
}

// PATCH /api/v1/admin/coupons — update an existing coupon
async function patchHandler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const body = await req.json().catch(() => ({} as any))
  const id = body.id
  if (!id) return badRequest('Coupon id is required')

  const existing = await db.coupon.findUnique({ where: { id } })
  if (!existing) return badRequest('Coupon not found')

  // Build update data — only fields that are explicitly provided
  const data: any = {}
  const allowedFields = [
    'description', 'type', 'value', 'maxDiscount', 'minOrder',
    'validFrom', 'validUntil', 'usageLimit', 'perUserLimit',
    'pharmacyId', 'category', 'active',
  ]
  for (const f of allowedFields) {
    if (body[f] !== undefined) {
      if (f === 'validFrom' || f === 'validUntil') {
        data[f] = body[f] ? new Date(body[f]) : null
      } else if (f === 'value' || f === 'maxDiscount' || f === 'minOrder') {
        data[f] = body[f] === '' || body[f] == null ? null : parseFloat(body[f])
      } else if (f === 'usageLimit' || f === 'perUserLimit') {
        data[f] = parseInt(body[f], 10)
      } else {
        data[f] = body[f]
      }
    }
  }

  const coupon = await db.coupon.update({ where: { id }, data })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'COUPON_UPDATED',
      resourceType: 'Coupon',
      resourceId: coupon.id,
      metadata: JSON.stringify({ code: coupon.code, fields: Object.keys(data) }),
    },
  })

  return ok({ coupon })
}

export const GET = withObservability({ name: 'admin.coupons.list' }, getHandler)
export const POST = withObservability({ name: 'admin.coupons.create' }, postHandler)
export const PATCH = withObservability({ name: 'admin.coupons.update' }, patchHandler)
