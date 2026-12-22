import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { ROLES } from '@/lib/constants';
import { toPaise } from '@/lib/money'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, intSchema, numericSchema, paiseSchema, scalarSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const postBodySchema = z.object({
  quantity: intSchema.nullable().optional(),
  mrpPaise: paiseSchema.nullable().optional(),
  mrp: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  sellingPricePaise: paiseSchema.nullable().optional(),
  sellingPrice: numericSchema.pipe(z.number().min(0)).nullable().optional(),
  availabilityStatus: scalarSchema.nullable().optional(),
  expiryDate: z.union([z.string().max(64), z.number()]).nullable().optional(),
  batchNumber: scalarSchema.nullable().optional(),
  medicineId: z.union([z.literal(''), idSchema]).nullable().optional(),
})

const patchBodySchema = z.object({
  inventoryId: z.union([z.literal(''), idSchema]).nullable().optional(),
  delta: intSchema.nullable().optional(),
  reason: scalarSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const postParamsSchema = z.object({
  id: idSchema,
})

const patchParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/pharmacies/[id]/inventory — list inventory for a pharmacy
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  const inventory = await db.inventory.findMany({
    where: { pharmacyId: id },
    include: { medicine: true },
    orderBy: { updatedAt: 'desc' },
  })
  return ok({ items: inventory, total: inventory.length })
}

// POST /api/v1/pharmacies/[id]/inventory — add or update inventory item
// Body: { medicineId, quantity, mrpPaise, sellingPricePaise, batchNumber?,
//         expiryDate?, availabilityStatus? }
// Money is paise; legacy mrp/sellingPrice are interpreted as rupees.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { medicineId } = body
  if (!medicineId) return badRequest('medicineId is required')

  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    return badRequest('You can only manage your own pharmacy inventory')
  }

  const quantity = Number(body.quantity ?? 0)
  const parsePaise = (paiseVal: any, rupeeVal: any): bigint | null => {
    if (paiseVal != null) {
      return Number.isSafeInteger(paiseVal) && paiseVal >= 0 ? BigInt(paiseVal) : null
    }
    if (rupeeVal != null && Number.isFinite(Number(rupeeVal)) && Number(rupeeVal) >= 0) {
      return toPaise(Number(rupeeVal))
    }
    return null
  }
  const mrp = parsePaise(body.mrpPaise, body.mrp)
  const sellingPrice = parsePaise(body.sellingPricePaise, body.sellingPrice) ?? mrp
  if (!Number.isInteger(quantity) || quantity < 0 || mrp == null || sellingPrice == null) {
    return badRequest('Invalid quantity/mrpPaise/sellingPricePaise')
  }
  if (sellingPrice > mrp) return badRequest('sellingPrice cannot exceed MRP')

  const expiryDate = body.expiryDate ? new Date(body.expiryDate) : null
  if (expiryDate && Number.isNaN(expiryDate.getTime())) return badRequest('expiryDate must be a valid date')
  if (expiryDate && expiryDate.getTime() < Date.now() - 86400000) {
    return badRequest('Expired medicine cannot be added to stock', 'EXPIRY_PAST')
  }
  // Quantity 0 can never be AVAILABLE, whatever the client sent.
  let availabilityStatus = body.availabilityStatus
  if (quantity === 0) availabilityStatus = 'OUT_OF_STOCK'
  else if (!availabilityStatus || availabilityStatus === 'OUT_OF_STOCK') {
    availabilityStatus = quantity <= 5 ? 'LIMITED' : 'AVAILABLE'
  }
  const batchNumber = body.batchNumber || null

  // Upsert inventory record (pharmacyId + medicineId is unique)
  const existing = await db.inventory.findUnique({
    where: { pharmacyId_medicineId: { pharmacyId: id, medicineId } },
  })

  let inv
  if (existing) {
    inv = await db.inventory.update({
      where: { id: existing.id },
      data: { quantity, mrp, sellingPrice, availabilityStatus, expiryDate, batchNumber },
      include: { medicine: true },
    })
  } else {
    inv = await db.inventory.create({
      data: { pharmacyId: id, medicineId, quantity, mrp, sellingPrice, availabilityStatus, expiryDate, batchNumber },
      include: { medicine: true },
    })
  }

  // Audit + realtime notify
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'INVENTORY_UPDATED',
      resourceType: 'Inventory',
      resourceId: inv.id,
      metadata: JSON.stringify({ medicineId, quantity }),
    },
  })
  await relay({
    channel: channels.pharmacy(id),
    event: 'inventory:update',
    payload: { inventory: inv },
  })

  return ok({ inventory: inv })
}

// PATCH /api/v1/pharmacies/[id]/inventory — adjust quantity (delta)
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { inventoryId, delta } = body
  if (!inventoryId) return badRequest('inventoryId required')
  const pharmacy = await db.pharmacy.findUnique({ where: { id }, select: { userId: true } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    const member = await db.pharmacyMember.findUnique({
      where: { pharmacyId_userId: { pharmacyId: id, userId: session.userId } },
      select: { id: true },
    })
    if (!member) return badRequest('You can only manage your own pharmacy inventory')
  }
  const existing = await db.inventory.findUnique({ where: { id: inventoryId } })
  if (!existing || existing.pharmacyId !== id) return notFound('Inventory item not found')

  // Delta may be negative (adjustment down) but must be an integer and
  // may not drive quantity below zero — reject instead of silently
  // flooring, so stock records never hide a counting error.
  const deltaQty = Number(delta)
  if (!Number.isInteger(deltaQty)) return badRequest('delta must be an integer')
  const newQty = existing.quantity + deltaQty
  if (newQty < 0) return badRequest('delta would make quantity negative')
  const availabilityStatus = newQty === 0 ? 'OUT_OF_STOCK' : newQty <= 5 ? 'LIMITED' : 'AVAILABLE'
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (deltaQty !== 0 && !reason) return badRequest('A reason is required for stock adjustment', 'REASON_REQUIRED')
  const updated = await db.inventory.update({
    where: { id: inventoryId },
    data: { quantity: newQty, availabilityStatus },
    include: { medicine: true },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'INVENTORY_ADJUSTED', resourceType: 'Inventory', resourceId: inventoryId,
      metadata: JSON.stringify({ pharmacyId: id, delta: deltaQty, newQty, reason }),
    },
  }).catch(() => {})
  return ok({ inventory: updated })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
