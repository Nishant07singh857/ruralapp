import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, booleanSchema, idSchema, intSchema, longTextSchema, numericSchema, paiseSchema, shortTextSchema } from '@/lib/validation'
import { adminMfaGate } from '@/lib/admin-mfa-gate'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postHandlerBodySchema = z.object({
  code: shortTextSchema.nullable().optional(),
  type: z.string().trim().max(100).nullable().optional(),
  valuePaise: paiseSchema.nullable().optional(),
  value: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  maxDiscountPaise: paiseSchema.nullable().optional(),
  maxDiscount: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  minOrderPaise: numericSchema.nullable().optional(),
  minOrder: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  validFrom: z.union([z.string().max(64), z.number()]).nullable().optional(),
  validUntil: z.union([z.string().max(64), z.number()]).nullable().optional(),
  usageLimit: intSchema.nullable().optional(),
  perUserLimit: intSchema.nullable().optional(),
  pharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  description: longTextSchema.nullable().optional(),
  active: booleanSchema.nullable().optional(),
})

const patchHandlerBodySchema = z.object({
  id: z.union([z.literal(''), idSchema]).nullable().optional(),
  description: longTextSchema.nullable().optional(),
  type: z.string().trim().max(100).nullable().optional(),
  value: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  maxDiscount: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  minOrder: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  validFrom: z.union([z.string().max(64), z.number()]).nullable().optional(),
  validUntil: z.union([z.string().max(64), z.number()]).nullable().optional(),
  usageLimit: intSchema.nullable().optional(),
  perUserLimit: intSchema.nullable().optional(),
  pharmacyId: z.union([z.literal(''), idSchema]).nullable().optional(),
  category: z.string().trim().max(100).nullable().optional(),
  active: booleanSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/coupons — list ALL coupons (admin only)
async function getHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const coupons = await db.coupon.findMany({
    include: {
      _count: { select: { redemptions: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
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
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'creating a coupon')
  if (mfaGate) return mfaGate

  const parsedBody = await parseBody(req, postHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const code = (body.code || '').toString().trim().toUpperCase()
  const type = body.type // PERCENTAGE | FLAT | FREE_DELIVERY
  // Money is paise: FLAT value, maxDiscount and minOrder are integer paise;
  // PERCENTAGE value is percent-points. *Paise aliases accepted.
  const valueRaw = body.valuePaise ?? body.value ?? 0
  const value = Number(valueRaw)
  const maxDiscountRaw = body.maxDiscountPaise ?? body.maxDiscount
  const maxDiscount = maxDiscountRaw != null && maxDiscountRaw !== '' ? Number(maxDiscountRaw) : null
  const minOrder = Number(body.minOrderPaise ?? body.minOrder ?? 0)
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
  if (type !== 'FREE_DELIVERY' && (!Number.isSafeInteger(value) || value <= 0)) return badRequest('Value must be a positive integer (paise for FLAT, percent-points for PERCENTAGE)')
  if (type === 'PERCENTAGE' && value > 100) return badRequest('Percentage value cannot exceed 100')
  if (!Number.isSafeInteger(minOrder) || minOrder < 0) return badRequest('Invalid minOrder (integer paise)')
  if (maxDiscount != null && (!Number.isSafeInteger(maxDiscount) || maxDiscount < 0)) return badRequest('Invalid maxDiscount (integer paise)')
  if (Number.isNaN(usageLimit) || usageLimit < 1) return badRequest('Invalid usageLimit')
  if (Number.isNaN(perUserLimit) || perUserLimit < 1) return badRequest('Invalid perUserLimit')
  if (Number.isNaN(validFrom.getTime()) || (validUntil && Number.isNaN(validUntil.getTime()))) {
    return badRequest('Invalid validity dates')
  }
  if (validUntil && validUntil <= validFrom) return badRequest('validUntil must be after validFrom')
  if (validUntil && validUntil.getTime() < Date.now()) return badRequest('validUntil is in the past')
  if (perUserLimit > usageLimit) return badRequest('perUserLimit cannot exceed usageLimit')
  if (maxDiscount != null && maxDiscount <= 0) return badRequest('maxDiscount must be positive')
  if (pharmacyId) {
    const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId }, select: { id: true } })
    if (!pharmacy) return badRequest('Pharmacy not found for pharmacyId')
  }

  const existing = await db.coupon.findUnique({ where: { code } })
  if (existing) return badRequest('Coupon code already exists')

  const coupon = await db.coupon.create({
    data: {
      code,
      description,
      type,
      value: type === 'FREE_DELIVERY' ? 0n : BigInt(value),
      maxDiscount: maxDiscount == null ? null : BigInt(maxDiscount),
      minOrder: BigInt(minOrder),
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
      metadata: JSON.stringify({ code, type, value, unit: type === 'FLAT' ? 'paise' : 'percent-points' }),
    },
  })

  return ok({ coupon })
}

// PATCH /api/v1/admin/coupons — update an existing coupon
async function patchHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const mfaGate = adminMfaGate(session, 'changing a coupon')
  if (mfaGate) return mfaGate

  const parsedBody = await parseBody(req, patchHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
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
        // Integer paise (value: percent-points when type=PERCENTAGE).
        if (body[f] === '' || body[f] == null) data[f] = f === 'maxDiscount' ? null : 0n
        else if (!Number.isSafeInteger(Number(body[f])) || Number(body[f]) < 0) {
          return badRequest(`Invalid ${f} (integer paise required)`)
        } else data[f] = BigInt(Number(body[f]))
      } else if (f === 'usageLimit' || f === 'perUserLimit') {
        data[f] = parseInt(body[f], 10)
      } else {
        data[f] = body[f]
      }
    }
  }

  if (data.type !== undefined && !['PERCENTAGE', 'FLAT', 'FREE_DELIVERY'].includes(data.type)) {
    return badRequest('Invalid coupon type')
  }
  const effectiveType = data.type ?? existing.type
  if (effectiveType === 'PERCENTAGE' && data.value !== undefined && data.value > 100n) {
    return badRequest('Percentage value cannot exceed 100')
  }
  for (const f of ['usageLimit', 'perUserLimit'] as const) {
    if (data[f] !== undefined && (!Number.isInteger(data[f]) || data[f] < 1)) {
      return badRequest(`Invalid ${f}`)
    }
  }
  const effFrom = data.validFrom !== undefined ? data.validFrom : existing.validFrom
  const effUntil = data.validUntil !== undefined ? data.validUntil : existing.validUntil
  if ((effFrom && Number.isNaN(new Date(effFrom).getTime())) ||
      (effUntil && Number.isNaN(new Date(effUntil).getTime()))) {
    return badRequest('Invalid validity dates')
  }
  if (effFrom && effUntil && new Date(effUntil) <= new Date(effFrom)) {
    return badRequest('validUntil must be after validFrom')
  }
  const effUsage = data.usageLimit ?? existing.usageLimit
  const effPerUser = data.perUserLimit ?? existing.perUserLimit
  if (effPerUser > effUsage) return badRequest('perUserLimit cannot exceed usageLimit')
  if (effectiveType !== 'FREE_DELIVERY' && data.value !== undefined && data.value <= 0n) {
    return badRequest('Value must be positive')
  }
  if (data.maxDiscount !== undefined && data.maxDiscount != null && data.maxDiscount <= 0n) {
    return badRequest('maxDiscount must be positive')
  }
  if (data.pharmacyId) {
    const pharmacy = await db.pharmacy.findUnique({ where: { id: data.pharmacyId }, select: { id: true } })
    if (!pharmacy) return badRequest('Pharmacy not found for pharmacyId')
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
