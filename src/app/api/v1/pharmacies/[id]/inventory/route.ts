import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/pharmacies/[id]/inventory — list inventory for a pharmacy
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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
// Body: { medicineId, quantity, mrp, sellingPrice, batchNumber?, expiryDate?, availabilityStatus? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'])
  if (!session) return badRequest('Only pharmacy admins can update inventory')

  const body = await req.json().catch(() => ({} as any))
  const { medicineId } = body
  if (!medicineId) return badRequest('medicineId is required')

  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    return badRequest('You can only manage your own pharmacy inventory')
  }

  const quantity = parseInt(body.quantity ?? '0')
  const mrp = parseFloat(body.mrp ?? '0')
  const sellingPrice = parseFloat(body.sellingPrice ?? mrp ?? '0')
  if (Number.isNaN(quantity) || Number.isNaN(mrp)) return badRequest('Invalid quantity/mrp')

  let availabilityStatus = body.availabilityStatus
  if (!availabilityStatus) {
    availabilityStatus = quantity === 0 ? 'OUT_OF_STOCK' : quantity <= 5 ? 'LIMITED' : 'AVAILABLE'
  }

  const expiryDate = body.expiryDate ? new Date(body.expiryDate) : null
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
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'])
  if (!session) return badRequest('Unauthorized')
  const body = await req.json().catch(() => ({} as any))
  const { inventoryId, delta } = body
  if (!inventoryId) return badRequest('inventoryId required')
  const existing = await db.inventory.findUnique({ where: { id: inventoryId } })
  if (!existing || existing.pharmacyId !== id) return notFound('Inventory item not found')

  const newQty = Math.max(0, existing.quantity + parseInt(delta))
  const availabilityStatus = newQty === 0 ? 'OUT_OF_STOCK' : newQty <= 5 ? 'LIMITED' : 'AVAILABLE'
  const updated = await db.inventory.update({
    where: { id: inventoryId },
    data: { quantity: newQty, availabilityStatus },
    include: { medicine: true },
  })
  return ok({ inventory: updated })
}
