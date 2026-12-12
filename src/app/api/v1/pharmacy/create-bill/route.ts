import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const session = await requireRole(req, [ROLES.PHARMACY_ADMIN])
  if (!session || !session.pharmacyId) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  if (!body.prescriptionId) return badRequest('prescriptionId required')

  const prescription = await db.prescription.findUnique({
    where: { id: body.prescriptionId },
    include: { items: true },
  })

  if (!prescription) return badRequest('Prescription not found')
  if (prescription.pharmacyId && prescription.pharmacyId !== session.pharmacyId) {
    return badRequest('Prescription is routed to a different pharmacy')
  }

  // Create a counter bill (Order)
  // For simplicity, we just assign a generic total amount or base it on items, 
  // but we apply the discount amount provided by the doctor.
  const medicineTotal = prescription.items.length * 100 // dummy calculation for counter bill
  const discountAmount = prescription.discountAmount || 0
  const totalAmount = Math.max(0, medicineTotal - discountAmount)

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
        create: prescription.items.map(it => ({
          medicineId: 'counter-sale', // generic
          medicineName: it.medicineName,
          quantity: it.quantity || 1,
          unitPrice: 100, // dummy price
          totalPrice: (it.quantity || 1) * 100,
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

