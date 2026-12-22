import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/delivery/orders
// Returns all orders that are currently in the delivery partner's workflow:
//   - status READY_FOR_PICKUP (waiting to be picked up from pharmacy)
//   - status OUT_FOR_DELIVERY (in transit)
// All such orders have a Delivery record (created when order fulfilmentType=DELIVERY).
// Partners see ONLY orders assigned to them (Delivery.partnerId); admins
// see all. Unassigned orders are invisible to partners until assignment
// via POST /delivery/orders/[id]/assign.
async function listDeliveryOrdersHandler(req: NextRequest) {
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const orders = await db.order.findMany({
    where: {
      status: { in: ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'CONFIRMED', 'PREPARING'] },
      fulfilmentType: 'DELIVERY',
      delivery:
        (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') ? { isNot: null } : { partnerId: session.userId },
    },
    include: {
      items: true,
      patient: { include: { user: { select: safeUserSelect } } },
      pharmacy: { select: { id: true, name: true, address: true, pincode: true, city: true, latitude: true, longitude: true, user: { select: { phone: true } } } },
      payment: { select: { id: true, amount: true, method: true, status: true, currency: true } },
      delivery: { select: { id: true, orderId: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true } }, // otp excluded: partner must receive it from patient, never read it from API
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
    orderBy: { updatedAt: 'asc' },
    take: 100,
  })

  return ok({ items: orders, total: orders.length })
}

export const GET = withObservability({ name: 'delivery.orders.list' }, listDeliveryOrdersHandler)
