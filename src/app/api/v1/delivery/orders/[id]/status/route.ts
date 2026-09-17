import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// Delivery-specific status machine. Mirrors the order status machine but for
// the Delivery row itself. The order's main status moves in lockstep:
//   - PICKED_UP        → order.status = OUT_FOR_DELIVERY
//   - DELIVERED         → order.status = DELIVERED (requires OTP)
// This route is the only place a DELIVERY_PARTNER can mutate order state.
const DELIVERY_FLOW: Record<string, string[]> = {
  ASSIGNED: ['ACCEPTED'],
  ACCEPTED: ['AT_PHARMACY'],
  AT_PHARMACY: ['PICKED_UP'],
  PICKED_UP: ['IN_TRANSIT'],
  IN_TRANSIT: ['ARRIVED'],
  ARRIVED: ['DELIVERED'],
  DELIVERED: [],
}

// Maps a delivery status to the corresponding order status. Some delivery
// statuses do not move the order (e.g. ACCEPTED, AT_PHARMACY) — those just
// update the Delivery row.
const DELIVERY_TO_ORDER_STATUS: Record<string, string | null> = {
  ACCEPTED: null,
  AT_PHARMACY: null,
  PICKED_UP: 'OUT_FOR_DELIVERY',
  IN_TRANSIT: null,
  ARRIVED: null,
  DELIVERED: 'DELIVERED',
}

// POST /api/v1/delivery/orders/[id]/status
// Body: { status, otp? }
// Updates the Delivery row's status. The DELIVERED transition requires OTP
// verification against Delivery.otp — mismatched/missing OTP → 400 with
// `INVALID_OTP` code. Updates Order + Delivery atomically inside a transaction.
async function updateDeliveryStatusHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!session) return badRequest('Delivery partner authentication required')

  const body = await req.json().catch(() => ({} as any))
  const nextStatus = (body.status || '').toString() as keyof typeof DELIVERY_FLOW

  const order = await db.order.findUnique({
    where: { id },
    include: { patient: { include: { user: true } }, pharmacy: true, delivery: true },
  })
  if (!order) return notFound('Order not found')
  if (!order.delivery) return badRequest('No delivery record for this order')

  const currentDeliveryStatus = order.delivery.status
  const allowed = DELIVERY_FLOW[currentDeliveryStatus] || []
  if (!allowed.includes(nextStatus)) {
    return badRequest(
      `Cannot transition delivery from ${currentDeliveryStatus} to ${nextStatus}`,
      'INVALID_TRANSITION',
    )
  }

  // ---------- OTP VERIFICATION (DELIVERED) ----------
  if (nextStatus === 'DELIVERED') {
    const providedOtp = (body.otp || '').toString().trim()
    if (!providedOtp) return badRequest('OTP required to mark order as delivered', 'OTP_REQUIRED')
    if (!order.delivery.otp) return badRequest('No OTP set for this delivery. Contact support.', 'OTP_MISSING')
    if (providedOtp !== order.delivery.otp) {
      return badRequest('Incorrect OTP. Please re-check with the customer.', 'INVALID_OTP')
    }
  }

  // ---------- ATOMIC UPDATE (transaction) ----------
  const orderStatus = DELIVERY_TO_ORDER_STATUS[nextStatus]
  const updated = await db.$transaction(async (tx) => {
    await tx.delivery.update({
      where: { orderId: id },
      data: { status: nextStatus },
    })

    if (orderStatus) {
      await tx.order.update({ where: { id }, data: { status: orderStatus } })
      await tx.orderStatusHistory.create({
        data: { orderId: id, status: orderStatus, notes: `Delivery: ${nextStatus}`, actorId: session.userId },
      })
    }

    return await tx.order.findUnique({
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
  })

  // ---------- POST-COMMIT SIDE EFFECTS ----------
  if (order.patient?.user) {
    const titles: Record<string, string> = {
      PICKED_UP: 'Order Picked Up',
      IN_TRANSIT: 'On the Way',
      ARRIVED: 'Delivery Partner Arrived',
      DELIVERED: 'Order Delivered',
    }
    const title = titles[nextStatus] || `Delivery: ${nextStatus}`
    const messages: Record<string, string> = {
      PICKED_UP: `Your order ${order.orderCode} has been picked up and is on the way.`,
      IN_TRANSIT: `Delivery partner is on the way with order ${order.orderCode}.`,
      ARRIVED: `Delivery partner has arrived at your address for order ${order.orderCode}.`,
      DELIVERED: `Your order ${order.orderCode} has been delivered. Thank you!`,
    }
    const message = messages[nextStatus] || `Delivery status: ${nextStatus}`
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: `DELIVERY_${nextStatus}`,
        title,
        message,
        data: JSON.stringify({ orderId: id, deliveryStatus: nextStatus }),
      },
    })
    await relay({
      channel: channels.user(order.patient.userId),
      event: events.NOTIFICATION,
      payload: { type: `DELIVERY_${nextStatus}`, title, message, orderId: id, deliveryStatus: nextStatus },
    })
  }

  // Realtime: anyone tracking the order (e.g. patient order-detail screen).
  await relay({
    channel: channels.order(id),
    event: events.DELIVERY_UPDATE,
    payload: { orderId: id, deliveryStatus: nextStatus, orderStatus: orderStatus || undefined },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `DELIVERY_${nextStatus}`,
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({
        orderCode: order.orderCode,
        from: currentDeliveryStatus,
        to: nextStatus,
        orderStatusSetTo: orderStatus,
        otpVerified: nextStatus === 'DELIVERED',
      }),
    },
  })

  return ok({ order: updated, deliveryStatus: nextStatus })
}

export const POST = withObservability({ name: 'delivery.orders.updateStatus' }, updateDeliveryStatusHandler)
