import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// Centralized state machine — prevents arbitrary status jumps
const ALLOWED: Record<string, string[]> = {
  REQUESTED: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  PHARMACY_RESPONDED: ['CONFIRMED', 'CANCELLED'],
  PRESCRIPTION_VERIFICATION: ['CONFIRMED', 'REJECTED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'],
  READY_FOR_PICKUP: ['DELIVERED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED'],
  DELIVERED: [],
  REJECTED: [],
  CANCELLED: [],
  FAILED: [],
  REFUNDED: [],
  EXPIRED: [],
}

// POST /api/v1/orders/[id]/status
// Body: { status, notes?, markPaid?, triggerDelivery? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'PATIENT', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const nextStatus = body.status
  const order = await db.order.findUnique({
    where: { id },
    include: { patient: { include: { user: true } }, pharmacy: true, payment: true, delivery: true },
  })
  if (!order) return notFound('Order not found')

  // Authorization: pharmacy can move to CONFIRMED/PREPARING/READY/OUT_FOR_DELIVERY; patient can CANCEL; admin can do all
  if (session.role === 'PATIENT' && nextStatus !== 'CANCELLED') return badRequest('Patients can only cancel')
  if (session.role === 'PHARMACY_ADMIN' && order.pharmacyId !== session.pharmacyId) return badRequest('Not your order')

  const allowed = ALLOWED[order.status] || []
  if (!allowed.includes(nextStatus)) return badRequest(`Cannot transition from ${order.status} to ${nextStatus}`)

  await db.order.update({ where: { id }, data: { status: nextStatus } })
  await db.orderStatusHistory.create({
    data: { orderId: id, status: nextStatus, notes: body.notes || null, actorId: session.userId },
  })

  // Update payment on confirm/cancel
  if (nextStatus === 'CONFIRMED' && body.markPaid && order.payment) {
    await db.payment.update({
      where: { orderId: id },
      data: { status: 'SUCCESS', transactionId: `MOCK-${Date.now()}` },
    })
  }
  if ((nextStatus === 'CANCELLED' || nextStatus === 'FAILED') && order.payment) {
    await db.payment.update({
      where: { orderId: id },
      data: { status: 'REFUNDED' },
    })
  }
  if (nextStatus === 'OUT_FOR_DELIVERY' && order.delivery) {
    await db.delivery.update({
      where: { orderId: id },
      data: { status: 'PICKED_UP' },
    })
  }
  if (nextStatus === 'DELIVERED' && order.delivery) {
    await db.delivery.update({
      where: { orderId: id },
      data: { status: 'DELIVERED' },
    })
  }

  // Notify patient
  if (order.patient?.user) {
    const titles: Record<string, string> = {
      CONFIRMED: 'Order Confirmed',
      PREPARING: 'Order Being Prepared',
      READY_FOR_PICKUP: 'Ready for Pickup',
      OUT_FOR_DELIVERY: 'Out for Delivery',
      DELIVERED: 'Order Delivered',
      CANCELLED: 'Order Cancelled',
      REJECTED: 'Order Rejected',
    }
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: `ORDER_${nextStatus}`,
        title: titles[nextStatus] || `Order ${nextStatus}`,
        message: `Your order ${order.orderCode} is now ${nextStatus.replace(/_/g, ' ')}.`,
        data: JSON.stringify({ orderId: id, status: nextStatus }),
      },
    })
    await relay({
      channel: channels.user(order.patient.userId),
      event: events.NOTIFICATION,
      payload: { type: `ORDER_${nextStatus}`, title: titles[nextStatus] || `Order ${nextStatus}`, message: `Order ${order.orderCode} → ${nextStatus}`, orderId: id },
    })
  }
  // Push to order channel (anyone tracking the order)
  await relay({ channel: channels.order(id), event: events.ORDER_STATUS, payload: { orderId: id, status: nextStatus } })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `ORDER_${nextStatus}`,
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, from: order.status, to: nextStatus }),
    },
  })

  const updated = await db.order.findUnique({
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
  return ok({ order: updated })
}
