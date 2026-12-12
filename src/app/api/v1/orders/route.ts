import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/orders — list orders (patient: own; pharmacy: theirs; admin: all)
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'DOCTOR', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')

  let where: any = {}
  if (session.role === ROLES.PATIENT && session.patientId) where.patientId = session.patientId
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) where.pharmacyId = session.pharmacyId

  const orders = await db.order.findMany({
    where,
    include: {
      items: true,
      patient: { include: { user: true } },
      pharmacy: true,
      payment: true,
      delivery: true,
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return ok({ items: orders, total: orders.length })
}
