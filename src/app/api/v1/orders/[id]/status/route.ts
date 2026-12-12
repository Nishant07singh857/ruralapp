import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { ROLES } from '@/lib/constants';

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
// Also serves as the implicit payments endpoint: pharmacies set markPaid=true
// alongside CONFIRMED to flip the linked Payment row to SUCCESS (mock gateway).
async function updateStatusHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'PATIENT', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const nextStatus = body.status
  const order = await db.order.findUnique({
    where: { id },
    include: { patient: { include: { user: true } }, pharmacy: true, payment: true, delivery: true },
  })
  if (!order) return notFound('Order not found')

  // Authorization: pharmacy can move to CONFIRMED/PREPARING/READY/OUT_FOR_DELIVERY; patient can CANCEL; admin can do all
  if (session.role === ROLES.PATIENT && nextStatus !== 'CANCELLED') return badRequest('Patients can only cancel')
  if (session.role === ROLES.PHARMACY_ADMIN && order.pharmacyId !== session.pharmacyId) return badRequest('Not your order')

  const allowed = ALLOWED[order.status] || []
  if (!allowed.includes(nextStatus)) return badRequest(`Cannot transition from ${order.status} to ${nextStatus}`)

  // Order status + payment + delivery updates are wrapped in a transaction so
  // a failure in the linked payment update cannot leave the order in an
  // inconsistent state.
  await db.$transaction(async (tx) => {
    await tx.order.update({ where: { id }, data: { status: nextStatus } })
    await tx.orderStatusHistory.create({
      data: { orderId: id, status: nextStatus, notes: body.notes || null, actorId: session.userId },
    })

    // Update payment on confirm/cancel
    if (nextStatus === 'CONFIRMED' && body.markPaid && order.payment) {
      await tx.payment.update({
        where: { orderId: id },
        data: { status: 'SUCCESS', transactionId: `MOCK-${Date.now()}` },
      })
    }
    if ((nextStatus === 'CANCELLED' || nextStatus === 'FAILED') && order.payment) {
      await tx.payment.update({
        where: { orderId: id },
        data: { status: 'REFUNDED' },
      })
    }
    if (nextStatus === 'OUT_FOR_DELIVERY' && order.delivery) {
      await tx.delivery.update({
        where: { orderId: id },
        data: { status: 'PICKED_UP' },
      })
    }
    if (nextStatus === 'DELIVERED' && order.delivery) {
      await tx.delivery.update({
        where: { orderId: id },
        data: { status: 'DELIVERED' },
      })
    }
  })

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

  // ---------- REFERRAL REWARD TRIGGER ----------
  // When an order is delivered, check if the patient was referred by someone.
  // If so, mark the referral as ELIGIBLE (first order delivered) and reward
  // the referrer with a ₹50 wallet credit (recorded as audit log + notification).
  if (nextStatus === 'DELIVERED' && order.patientId) {
    try {
      const referral = await db.referral.findFirst({
        where: { referredUserId: order.patient.userId, status: 'REGISTERED' },
      })
      if (referral) {
        // Verify this is the user's first delivered order
        const deliveredOrders = await db.order.count({
          where: {
            patientId: order.patientId,
            status: 'DELIVERED',
          },
        })
        if (deliveredOrders === 1) {
          // Move to REWARDED and grant wallet credit (mock — no wallet table
          // yet, so we record via audit log + notification)
          await db.referral.update({
            where: { id: referral.id },
            data: { status: 'REWARDED', completedAt: new Date() },
          })
          await db.notification.create({
            data: {
              userId: referral.referrerId,
              type: 'REFERRAL_REWARDED',
              title: 'Referral Reward Earned!',
              message: `Your referral placed and received their first order. ₹50 wallet credit added to your account.`,
              data: JSON.stringify({ referralId: referral.id, rewardAmount: referral.rewardAmount }),
            },
          })
          await db.auditLog.create({
            data: {
              actorId: session.userId,
              actorRole: session.role,
              action: 'REFERRAL_REWARDED',
              resourceType: 'Referral',
              resourceId: referral.id,
              metadata: JSON.stringify({
                referrerId: referral.referrerId,
                referredUserId: order.patient.userId,
                orderId: id,
                rewardAmount: referral.rewardAmount,
                walletCredit: 50,
              }),
            },
          })
        } else if (deliveredOrders > 1 && referral.status === 'REGISTERED') {
          // Not first order — still mark ELIGIBLE so the referrer sees it
          await db.referral.update({
            where: { id: referral.id },
            data: { status: 'ELIGIBLE' },
          })
        }
      }
    } catch (e: any) {
      console.error('[orders.updateStatus] referral reward failed:', e?.message)
    }
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `ORDER_${nextStatus}`,
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, from: order.status, to: nextStatus, markPaid: !!body.markPaid }),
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

export const POST = withObservability({ name: 'orders.updateStatus' }, updateStatusHandler)
