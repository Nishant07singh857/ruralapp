import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  prescriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const session = await requireRole(req, [ROLES.PHARMACY_ADMIN])
  if (!session || !session.pharmacyId) return badRequest('Authentication required')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  if (!body.prescriptionId) return badRequest('prescriptionId required')

  const prescription = await db.prescription.findUnique({
    where: { id: body.prescriptionId },
    include: { items: true },
  })

  if (!prescription) return badRequest('Prescription not found')
  if (prescription.pharmacyId && prescription.pharmacyId !== session.pharmacyId) {
    return badRequest('Prescription is routed to a different pharmacy')
  }

  // Create a counter bill (Order). Money is paise: placeholder unit price
  // Rs100 = 10000 paise per item until counter pricing is catalogue-backed;
  // discountAmount on the prescription is already paise.
  const UNIT_PRICE_PAISE = 10000n
  const medicineTotal = UNIT_PRICE_PAISE * BigInt(prescription.items.length)
  const discountAmount = prescription.discountAmount || 0n
  const totalAmount = medicineTotal > discountAmount ? medicineTotal - discountAmount : 0n

  const orderCode = 'ORD-' + Math.floor(100000 + Math.random() * 900000)

  const order = await db.order.create({
    data: {
      orderCode,
      patientId: prescription.patientId,
      pharmacyId: session.pharmacyId,
      status: 'DELIVERED', // Instant counter sale
      fulfilmentType: 'PICKUP',
      medicineTotal,
      discountAmount,
      totalAmount,
      prescriptionId: prescription.id,
      items: {
        create: prescription.items.map((it: any) => ({
          medicineId: null, // counter sale, not catalogue-linked
          medicineName: it.medicineName,
          quantity: it.quantity || 1,
          price: UNIT_PRICE_PAISE, // paise
          mrp: UNIT_PRICE_PAISE,
        }))
      }
    }
  })

  // Nullify the token so it can't be reused
  await db.prescription.update({
    where: { id: prescription.id },
    data: { tokenNumber: null }
  })

  return ok({ order })
}

