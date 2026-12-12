import { NextRequest } from 'next/server'
import { randomInt } from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { evaluateCounterBill } from '@/lib/schedule-gate'
import { z } from 'zod'
import { parseBody, idSchema, paiseSchema, shortTextSchema } from '@/lib/validation'

// Counter bill (final-audit P1 rewrite). Previously this created an
// instantly-DELIVERED order from free-text Rx items at a placeholder
// Rs100/item with no schedule gate — a Schedule H/H1/X bypass.
// Now: caller must send items[] with an explicit pricePaise per item,
// every item must be on the prescription, Schedule X is blocked, and
// H/H1 (or catalogue-unknown) items require a VERIFIED prescription.
// See evaluateCounterBill in src/lib/schedule-gate.ts.
const postBodySchema = z.object({
  prescriptionId: idSchema,
  items: z
    .array(
      z.object({
        medicineName: shortTextSchema.min(1),
        quantity: z.number().int().min(1).max(1000).nullable().optional(),
        pricePaise: paiseSchema,
        mrpPaise: paiseSchema.nullable().optional(),
      }),
    )
    .min(1)
    .max(100),
})

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const gate = await roleGate(req, [ROLES.PHARMACY_ADMIN, ROLES.PHARMACIST])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.pharmacyId) return forbidden('Pharmacy profile not found for this account')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data

  const prescription = await db.prescription.findUnique({
    where: { id: body.prescriptionId },
    include: { items: true },
  })
  if (!prescription) return notFound('Prescription not found')
  if (prescription.pharmacyId && prescription.pharmacyId !== session.pharmacyId) {
    return forbidden('Prescription is routed to a different pharmacy')
  }
  if (prescription.items.length === 0) {
    return badRequest('Prescription has no items to bill')
  }

  // Catalogue lookup for schedule classification (exact name, insensitive).
  const names = body.items.map((i) => i.medicineName.trim())
  const catalogue = await db.medicine.findMany({
    where: { OR: names.map((name) => ({ name: { equals: name, mode: 'insensitive' as const } })) },
    select: { id: true, name: true, schedule: true, prescriptionRequired: true },
  })
  const byName = new Map(catalogue.map((m) => [m.name.trim().toLowerCase(), m]))

  const decision = evaluateCounterBill(
    body.items.map((i) => ({
      medicineName: i.medicineName,
      quantity: i.quantity ?? 1,
      pricePaise: i.pricePaise,
      catalogue: byName.get(i.medicineName.trim().toLowerCase()) ?? null,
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

  const order = await db.order.create({
    data: {
      orderCode,
      patientId: prescription.patientId,
      pharmacyId: session.pharmacyId,
      status: 'DELIVERED', // Instant counter sale, gate already passed above
      fulfilmentType: 'PICKUP',
      gateStatus: decision.highestSchedule === 'OTC' ? 'NOT_REQUIRED' : 'APPROVED',
      medicineTotal,
      discountAmount,
      totalAmount,
      prescriptionId: prescription.id,
      items: {
        create: body.items.map((it) => {
          const med = byName.get(it.medicineName.trim().toLowerCase())
          return {
            medicineId: med?.id ?? null,
            medicineName: it.medicineName.trim(),
            quantity: it.quantity ?? 1,
            price: BigInt(it.pricePaise),
            mrp: BigInt(it.mrpPaise ?? it.pricePaise),
          }
        }),
      },
    },
    include: { items: true },
  })

  // Nullify the token so it can't be reused
  await db.prescription.update({
    where: { id: prescription.id },
    data: { tokenNumber: null },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'COUNTER_BILL_CREATED',
      resourceType: 'Order',
      resourceId: order.id,
      metadata: JSON.stringify({
        prescriptionId: prescription.id,
        highestSchedule: decision.highestSchedule,
        totalAmount: totalAmount.toString(),
      }),
    },
  }).catch(() => {})

  return ok({ order })
}
