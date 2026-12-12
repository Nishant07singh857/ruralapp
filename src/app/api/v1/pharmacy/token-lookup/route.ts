import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const session = await requireRole(req, [ROLES.PHARMACY_ADMIN])
  if (!session) return badRequest('Authentication required')

  const { searchParams } = new URL(req.url)
  const token = searchParams.get('token')
  if (!token) return badRequest('Token required')

  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)

  // Find today's prescription for this specific pharmacy with the given token
  const prescriptions = await db.prescription.findMany({
    where: { 
      tokenNumber: token,
      pharmacyId: session.pharmacyId,
      createdAt: { gte: startOfDay }
    },
    include: { items: true, patient: { include: { user: true } }, doctor: { include: { user: true } } },
    orderBy: { createdAt: 'desc' },
    take: 1
  })

  const prescription = prescriptions[0]

  if (!prescription) return badRequest('Invalid or expired token number')

  return ok({ prescription })
}


