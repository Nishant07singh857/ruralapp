import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/delivery/orders/[id]
// Returns the full picture a delivery partner needs: order, items, patient
// (name + phone for tel: link + address + pincode), pharmacy (pickup address
// + pincode + phone), payment method, and delivery record (status, ETA, OTP).
async function getDeliveryOrderHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!session) return badRequest('Delivery partner authentication required')

  const order = await db.order.findUnique({
    where: { id },
    include: {
      items: { include: { medicine: true } },
      patient: { include: { user: true } },
      pharmacy: true,
      payment: true,
      delivery: true,
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
  })
  if (!order) return notFound('Order not found')
  if (order.fulfilmentType !== 'DELIVERY' || !order.delivery) return badRequest('Order is not a delivery order')

  return ok({ order })
}

export const GET = withObservability({ name: 'delivery.orders.get' }, getDeliveryOrderHandler)
