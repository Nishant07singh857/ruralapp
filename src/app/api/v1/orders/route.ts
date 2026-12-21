import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, forbidden, roleGate } from '@/lib/api'
import { ROLES } from '@/lib/constants'
import { safeUserSelect } from '@/lib/safe-user'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET /api/v1/orders — list orders (patient: own; pharmacy: theirs; admin: all).
// Fail closed: a role that needs a profile id but has none gets 403, never
// the full table. DELIVERY_PARTNER is scoped to Delivery.partnerId; DOCTOR
// has no scoping relation on Order and is denied.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN', 'DOCTOR', 'DELIVERY_PARTNER'])
  if (!gate.session) return gate.response
  const session = gate.session

  const where: any = {}
  if (session.role === ROLES.PATIENT) {
    const patientId = session.patientId
      || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!patientId) return forbidden('Patient profile not found')
    where.patientId = patientId
  } else if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) {
    const pharmacyId = session.pharmacyId
      || (await db.pharmacy.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!pharmacyId) return forbidden('Pharmacy profile not found')
    where.pharmacyId = pharmacyId
  } else if (session.role === ROLES.DELIVERY_PARTNER) {
    where.delivery = { partnerId: session.userId }
  } else if (session.role === ROLES.DOCTOR) {
    return forbidden('Orders are not available for this role')
  }
  // ADMIN / SUPER_ADMIN: unscoped

  const orders = await db.order.findMany({
    where,
    include: {
      items: { select: { id: true, medicineId: true, medicineName: true, quantity: true, price: true, mrp: true } },
      patient: { select: { id: true, userId: true, user: { select: safeUserSelect } } },
      pharmacy: {
        select: {
          id: true, name: true, ownerName: true, address: true, pincode: true,
          city: true, state: true, latitude: true, longitude: true,
          operatingHours: true, rating: true, verificationStatus: true,
        },
      },
      payment: { select: { id: true, amount: true, method: true, status: true, createdAt: true, updatedAt: true } },
      delivery: { select: { id: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true } },
      statusHistory: { orderBy: { createdAt: 'asc' }, select: { id: true, status: true, notes: true, createdAt: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return ok({ items: orders, total: orders.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
