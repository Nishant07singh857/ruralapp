import { NextRequest } from 'next/server'
import { randomInt } from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { evaluateCounterBill } from '@/lib/schedule-gate'
import { reserveStock, consumeStock, InsufficientStock } from '@/lib/stock'
import { counterBillIdempotencyKey, clientPriceMismatches } from '@/lib/order-security'
import { z } from 'zod'
import { parseBody, idSchema, paiseSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Counter bill (report §9.6). Rules:
// - Only a prescription ROUTED to this pharmacy (prescription.pharmacyId
//   === session pharmacy) can be billed; unrouted / other-pharmacy Rx
//   ids are rejected. REJECTED/EXPIRED prescriptions cannot be billed.
// - One bill per prescription: the order carries the deterministic
//   idempotencyKey counter-bill:<prescriptionId> (Order.idempotencyKey
//   is @unique), so repeats/concurrent calls replay the same bill
//   instead of minting unlimited DELIVERED orders. An Rx already
//   fulfilled by a live (non-cancelled) order cannot be billed again.
// - Every item must be a catalogue medicine stocked at this pharmacy,
//   priced from Inventory.sellingPrice (client pricePaise that differs
//   is rejected), quantity not above the prescribed quantity, and stock
//   is decremented transactionally (reserve + consume in the same tx).
const postBodySchema = z.object({
  prescriptionId: idSchema,
  idempotencyKey: scalarSchema.nullable().optional(),
  items: z
    .array(
      z.object({
        medicineName: shortTextSchema.min(1),
        quantity: z.number().int().min(1).max(1000).nullable().optional(),
        pricePaise: paiseSchema.nullable().optional(),
        mrpPaise: paiseSchema.nullable().optional(),
      }),
    )
    .min(1)
    .max(100),
})

export const runtime = 'nodejs'

async function POSTHandler(req: NextRequest) {
  const gate = await roleGate(req, [ROLES.PHARMACY_ADMIN, ROLES.PHARMACIST])
  if (!gate.session) return gate.response
  const session = gate.session
  const pharmacyId =
    session.pharmacyId ||
    (await db.pharmacy.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!pharmacyId) return forbidden('Pharmacy profile not found for this account')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const billKey = counterBillIdempotencyKey(body.prescriptionId)

  // Idempotent replay: this Rx was already billed (one bill per Rx).
  const existingBill = await db.order.findUnique({
    where: { idempotencyKey: billKey },
    include: { items: true },
  })
  if (existingBill) {
    if (existingBill.pharmacyId !== pharmacyId) return forbidden('Prescription is routed to a different pharmacy')
    return ok({ order: existingBill, idempotentReplay: true })
  }

  const prescription = await db.prescription.findUnique({
    where: { id: body.prescriptionId },
    include: { items: true },
  })
  if (!prescription) return notFound('Prescription not found')
  if (!prescription.pharmacyId || prescription.pharmacyId !== pharmacyId) {
    return forbidden('Prescription is not routed to this pharmacy')
  }
  if (
    ['REJECTED', 'EXPIRED'].includes(prescription.status) ||
    prescription.verificationStatus === 'REJECTED'
  ) {
    return badRequest(`Prescription is ${prescription.status}; it cannot be billed`, 'RX_NOT_BILLABLE')
  }
  if (prescription.items.length === 0) {
    return badRequest('Prescription has no items to bill')
  }

  // Consumed check: a live order already fulfilling this Rx blocks a
  // second dispensing (counter bill or otherwise).
  const priorOrder = await db.order.findFirst({
    where: {
      prescriptionId: prescription.id,
      status: { notIn: ['CANCELLED', 'REJECTED', 'FAILED', 'EXPIRED'] },
    },
    select: { id: true, orderCode: true },
  })
  if (priorOrder) {
    return badRequest(
      `Prescription already fulfilled by order ${priorOrder.orderCode}; it cannot be billed again`,
      'RX_ALREADY_BILLED',
    )
  }

  // Aggregate duplicate lines; quantity may not exceed prescribed qty.
  const rxQtyByName = new Map<string, number | null>()
  for (const item of prescription.items) {
    rxQtyByName.set(item.medicineName.trim().toLowerCase(), item.quantity ?? null)
  }
  const aggregated = new Map<string, { medicineName: string; quantity: number; pricePaise: number | null }>()
  for (const item of body.items) {
    const key = item.medicineName.trim().toLowerCase()
    const prev = aggregated.get(key)
    aggregated.set(key, {
      medicineName: item.medicineName.trim(),
      quantity: (prev?.quantity ?? 0) + (item.quantity ?? 1),
      pricePaise: item.pricePaise ?? prev?.pricePaise ?? null,
    })
  }
  const lines = [...aggregated.values()]
  for (const line of lines) {
    const rxQty = rxQtyByName.get(line.medicineName.toLowerCase())
    if (rxQty != null && line.quantity > rxQty) {
      return badRequest(
        `Quantity for "${line.medicineName}" exceeds the prescribed quantity (${rxQty})`,
        'QTY_EXCEEDS_PRESCRIPTION',
      )
    }
  }

  // Catalogue + stock lookup: price and stock are server-side only.
  const names = lines.map((i) => i.medicineName)
  const catalogue = await db.medicine.findMany({
    where: { OR: names.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
    select: { id: true, name: true, schedule: true, prescriptionRequired: true },
  })
  const byName = new Map(catalogue.map((m) => [m.name.trim().toLowerCase(), m]))

  const pricedLines: Array<{
    medicineId: string
    medicineName: string
    quantity: number
    price: bigint
    mrp: bigint
  }> = []
  for (const line of lines) {
    const med = byName.get(line.medicineName.toLowerCase())
    if (!med) {
      return badRequest(
        `"${line.medicineName}" is not in the catalogue; counter bills require a stocked catalogue medicine`,
        'ITEM_NOT_STOCKED',
      )
    }
    const inv = await db.inventory.findUnique({
      where: { pharmacyId_medicineId: { pharmacyId, medicineId: med.id } },
    })
    if (!inv) {
      return badRequest(`"${med.name}" is not stocked at this pharmacy`, 'ITEM_NOT_STOCKED')
    }
    if (
      line.pricePaise != null &&
      clientPriceMismatches(BigInt(line.pricePaise), inv.sellingPrice)
    ) {
      return badRequest(
        `Price for "${med.name}" does not match the pharmacy catalogue price`,
        'PRICE_MISMATCH',
      )
    }
    pricedLines.push({
      medicineId: med.id,
      medicineName: med.name,
      quantity: line.quantity,
      price: inv.sellingPrice,
      mrp: inv.mrp,
    })
  }

  const decision = evaluateCounterBill(
    pricedLines.map((i) => ({
      medicineName: i.medicineName,
      quantity: i.quantity,
      pricePaise: Number(i.price),
      catalogue: byName.get(i.medicineName.toLowerCase()) ?? null,
    })),
    prescription,
  )
  if (!decision.ok) {
    const blocked = decision.code === 'SCHEDULE_X_BLOCKED' || decision.code === 'VERIFIED_RX_REQUIRED'
    return blocked
      ? forbidden(decision.reason || 'Counter bill blocked by schedule gate')
      : badRequest(decision.reason || 'Counter bill rejected', decision.code)
  }

  const medicineTotal = decision.medicineTotalPaise
  const discountAmount = prescription.discountAmount || 0n
  const totalAmount = medicineTotal > discountAmount ? medicineTotal - discountAmount : 0n
  const orderCode = 'ORD-' + randomInt(100000, 1000000)

  let order: any
  try {
    order = await db.$transaction(async (tx: any) => {
      // Re-check consumption inside the tx; the unique billKey is the
      // atomic backstop against concurrent duplicate bills.
      const raced = await tx.order.findUnique({ where: { idempotencyKey: billKey } })
      if (raced) throw new Error('RX_ALREADY_BILLED')
      const created = await tx.order.create({
        data: {
          orderCode,
          idempotencyKey: billKey,
          patientId: prescription.patientId,
          pharmacyId,
          status: 'DELIVERED', // Instant counter sale, gate already passed above
          fulfilmentType: 'PICKUP',
          gateStatus: decision.highestSchedule === 'OTC' ? 'NOT_REQUIRED' : 'APPROVED',
          medicineTotal,
          discountAmount,
          totalAmount,
          prescriptionId: prescription.id,
          items: { create: pricedLines },
          statusHistory: { create: [{ status: 'DELIVERED', actorId: session.userId, notes: 'Counter bill' }] },
          payment: {
            create: {
              amount: totalAmount,
              method: 'COD',
              status: 'SUCCESS',
              currency: 'INR',
              transactionId: `COUNTER-${orderCode}`,
            },
          },
        },
        include: { items: true },
      })
      // Stock decrement, transactionally: reserve (conditional, FEFO /
      // inventory decrement) then consume, all-or-nothing with the bill.
      await reserveStock(tx, {
        pharmacyId,
        orderId: created.id,
        items: pricedLines,
        actorId: session.userId,
      })
      await consumeStock(tx, { orderId: created.id, actorId: session.userId })
      // Consume the routed token so token lookup cannot re-open it.
      await tx.prescription.update({
        where: { id: prescription.id },
        data: { tokenNumber: null },
      })
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'COUNTER_BILL_CREATED',
          resourceType: 'Order',
          resourceId: created.id,
          metadata: JSON.stringify({
            prescriptionId: prescription.id,
            highestSchedule: decision.highestSchedule,
            totalAmount: totalAmount.toString(),
            idempotencyKey: body.idempotencyKey || null,
          }),
        },
      })
      return created
    })
  } catch (e: any) {
    if (e instanceof InsufficientStock) return badRequest(e.message, 'OUT_OF_STOCK')
    if (e?.message === 'RX_ALREADY_BILLED' || e?.code === 'P2002') {
      const existing = await db.order.findUnique({
        where: { idempotencyKey: billKey },
        include: { items: true },
      })
      if (existing && existing.pharmacyId === pharmacyId) {
        return ok({ order: existing, idempotentReplay: true })
      }
      return badRequest('Prescription already billed', 'RX_ALREADY_BILLED')
    }
    throw e
  }

  return ok({ order, idempotentReplay: false })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
