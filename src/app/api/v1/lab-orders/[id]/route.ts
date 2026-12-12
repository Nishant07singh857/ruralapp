import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/lab-orders/[id] — lab order detail
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PATIENT', 'ADMIN', 'LAB_OPERATOR'])
  if (!session) return badRequest('Authentication required')

  const order = await db.labOrder.findUnique({
    where: { id },
    include: {
      lab: true,
      test: true,
      patient: { include: { user: true } },
    },
  })
  if (!order) return notFound('Lab order not found')

  // Patient may only see their own orders
  if (session.role === ROLES.PATIENT && session.patientId !== order.patientId) {
    return badRequest('Not your order')
  }

  return ok({ order })
}
