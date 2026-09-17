import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// POST /api/v1/delivery/orders/[id]/location
// Body: { lat, lng }
// For the MVP, partner GPS pings are simply persisted to the AuditLog so we
// have a tamper-evident trail of where the partner was during the delivery.
// A future schema can add a DeliveryLocation model with a proper spatial
// index for live map rendering.
async function updateLocationHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!session) return badRequest('Delivery partner authentication required')

  const body = await req.json().catch(() => ({} as any))
  const lat = Number(body.lat)
  const lng = Number(body.lng)
  if (Number.isNaN(lat) || Number.isNaN(lng)) return badRequest('lat and lng (numbers) required')
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return badRequest('Coordinates out of range')

  const order = await db.order.findUnique({ where: { id }, select: { id: true, orderCode: true } })
  if (!order) return badRequest('Order not found')

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'DELIVERY_LOCATION_PING',
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, lat, lng }),
    },
  })

  return ok({ ok: true, lat, lng, orderId: id })
}

export const POST = withObservability({ name: 'delivery.orders.updateLocation' }, updateLocationHandler)
