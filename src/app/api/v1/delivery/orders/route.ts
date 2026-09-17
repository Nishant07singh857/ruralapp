import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/delivery/orders
// Returns all orders that are currently in the delivery partner's workflow:
//   - status READY_FOR_PICKUP (waiting to be picked up from pharmacy)
//   - status OUT_FOR_DELIVERY (in transit)
// All such orders have a Delivery record (created when order fulfilmentType=DELIVERY).
// For now we return the full set — there is no per-partner assignment table.
// A future schema can add Delivery.partnerUserId.
async function listDeliveryOrdersHandler(req: NextRequest) {
  const session = await requireRole(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!session) return badRequest('Delivery partner authentication required')

  const orders = await db.order.findMany({
    where: {
      status: { in: ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'] },
      fulfilmentType: 'DELIVERY',
      delivery: { isNot: null },
    },
    include: {
      items: true,
      patient: { include: { user: true } },
      pharmacy: true,
      payment: true,
      delivery: true,
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: { updatedAt: 'asc' },
    take: 100,
  })

  return ok({ items: orders, total: orders.length })
}

export const GET = withObservability({ name: 'delivery.orders.list' }, listDeliveryOrdersHandler)
