import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, notFound, badRequest, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { isGateBlocking } from '@/lib/schedule-gate'
import { consumeStock } from '@/lib/stock'
import { creditWallet } from '@/lib/wallet'
import { formatINR, toPaise } from '@/lib/money'
import { timingSafeEqual } from 'crypto'
import { verifyOtp } from '@/lib/auth'
import { canTransition, nextDeliveryStates, DELIVERY_TO_ORDER_STATUS } from '@/lib/delivery-state'
import { dbx, isSchemaPendingError, recordDeliveryLedger } from '@/lib/delivery-ops'
import { paymentGateBlock } from '@/lib/order-security'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, numericSchema, otpSchema, paiseSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

const updateDeliveryStatusHandlerBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  otp: z.union([z.literal(''), otpSchema]).nullable().optional(),
  codCollectedPaise: paiseSchema.nullable().optional(),
  codCollected: numericSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const updateDeliveryStatusHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// Delivery status machine lives in src/lib/delivery-state.ts (pure,
// unit-tested): ASSIGNED -> ACCEPTED -> AT_PHARMACY -> PICKED_UP ->
// IN_TRANSIT -> ARRIVED -> DELIVERED (OTP-gated), FAILED/CANCELLED
// side-exits before pickup. Order status moves in lockstep per
// DELIVERY_TO_ORDER_STATUS. This route is the only place a
// DELIVERY_PARTNER can mutate order state.

// POST /api/v1/delivery/orders/[id]/status
// Body: { status, otp? }
// Updates the Delivery row's status. The DELIVERED transition requires OTP
// verification against Delivery.otp — mismatched/missing OTP → 400 with
// `INVALID_OTP` code. Updates Order + Delivery atomically inside a transaction.
async function updateDeliveryStatusHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, updateDeliveryStatusHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, updateDeliveryStatusHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const nextStatus = (body.status || '').toString()

  const order = await db.order.findUnique({
    where: { id },
    include: {
      patient: { include: { user: { select: safeUserSelect } } },
      pharmacy: { select: { id: true, name: true, address: true, pincode: true, city: true, userId: true, latitude: true, longitude: true } },
      payment: true,
      delivery: true,
    },
  })
  if (!order) return notFound('Order not found')
  if (!order.delivery) return badRequest('No delivery record for this order')
  // Ownership: partners only ever see/update their assigned deliveries.
  if (session.role !== 'ADMIN' && order.delivery.partnerId !== session.userId) {
    return notFound('Order not found')
  }
  if (isGateBlocking(order.gateStatus)) {
    return badRequest('Order is blocked by the Schedule H/H1 pharmacist gate', 'GATE_PENDING')
  }

  // A cancelled/rejected/failed/refunded/expired order can never be
  // resurrected by the delivery machine.
  if (['CANCELLED', 'REJECTED', 'FAILED', 'REFUNDED', 'EXPIRED', 'DELIVERED'].includes(order.status)) {
    return badRequest(`Order is ${order.status}; delivery cannot proceed`, 'ORDER_TERMINAL')
  }
  // DELIVERED: assigned partner only (admin included in the ban) + OTP below.
  if (nextStatus === 'DELIVERED' && (session.role !== 'DELIVERY_PARTNER' || order.delivery.partnerId !== session.userId)) {
    return badRequest('Only the assigned delivery partner can mark this order delivered, with the patient OTP', 'DELIVERED_PARTNER_ONLY')
  }
  // Payment gate: non-COD must be SUCCESS before pickup/dispatch/delivery.
  const orderStatusForGate =
    nextStatus === 'DELIVERED' ? 'DELIVERED'
    : ['PICKED_UP', 'IN_TRANSIT', 'ARRIVED'].includes(nextStatus) ? 'OUT_FOR_DELIVERY'
    : null
  if (orderStatusForGate && paymentGateBlock(order.payment, orderStatusForGate)) {
    return badRequest('Payment must be successful before this order can be dispatched or delivered', 'PAYMENT_REQUIRED')
  }
  if (body.codCollectedPaise != null && (!Number.isSafeInteger(body.codCollectedPaise) || body.codCollectedPaise < 0)) {
    return badRequest('Invalid codCollectedPaise')
  }
  if (body.codCollected != null && Number.isFinite(Number(body.codCollected)) && Number(body.codCollected) < 0) {
    return badRequest('Invalid codCollected')
  }

  const currentDeliveryStatus = order.delivery.status
  if (!canTransition(currentDeliveryStatus, nextStatus)) {
    return badRequest(
      `Cannot transition delivery from ${currentDeliveryStatus} to ${nextStatus}. Allowed: ${nextDeliveryStates(currentDeliveryStatus).join(', ') || 'none'}`,
      'INVALID_TRANSITION',
    )
  }

  // ---------- OTP VERIFICATION (DELIVERED) ----------
  // Hashed compare when Delivery.otpHash is present (bcrypt, same
  // pattern as auth OTPs in src/lib/auth.ts); legacy rows with only a
  // plaintext Delivery.otp use a constant-time compare. Wrong attempts
  // are counted (otpAttempts) and lock the handover after 5 — the
  // patient/admin must re-issue. Attempts column is schema-pending:
  // pre-migration the count lives in the audit log and lockout is
  // best-effort (documented in C-delivery.md).
  let codCollectedForLedger: bigint | null = null
  if (nextStatus === 'DELIVERED') {
    const providedOtp = (body.otp || '').toString().trim()
    if (!providedOtp) return badRequest('OTP required to mark order as delivered', 'OTP_REQUIRED')
    const deliveryRow: any = order.delivery
    const otpHash: string | null = deliveryRow.otpHash ?? null
    if (!otpHash && !order.delivery.otp) {
      return badRequest('No OTP set for this delivery. Contact support.', 'OTP_MISSING')
    }
    if ((deliveryRow.otpAttempts ?? 0) >= 5) {
      return badRequest('Too many wrong OTP attempts. Contact support to re-issue.', 'OTP_LOCKED')
    }
    let valid = false
    if (otpHash) {
      valid = await verifyOtp(providedOtp, otpHash)
    } else if (order.delivery.otp) {
      const a = Buffer.from(providedOtp)
      const b = Buffer.from(order.delivery.otp)
      valid = a.length === b.length && timingSafeEqual(a, b)
    }
    if (!valid) {
      await dbx.delivery
        .update({ where: { orderId: id }, data: { otpAttempts: { increment: 1 } } })
        .catch((err: unknown) => {
          if (!isSchemaPendingError(err)) log.error({ msg: '[delivery.status] otpAttempts failed:', err: err })
        })
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'DELIVERY_OTP_FAILED',
          resourceType: 'Order',
          resourceId: id,
          metadata: JSON.stringify({ orderCode: order.orderCode }),
        },
      }).catch(() => undefined)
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
    if (nextStatus === 'PICKED_UP' || nextStatus === 'DELIVERED') {
      await consumeStock(tx, { orderId: id, actorId: session.userId })
    }
    // COD collection at handover, reconciled in paise.
    if (
      nextStatus === 'DELIVERED' &&
      order.payment?.method === 'COD' &&
      order.payment?.status === 'PENDING'
    ) {
      const collected =
        body.codCollectedPaise != null && Number.isSafeInteger(body.codCollectedPaise)
          ? BigInt(body.codCollectedPaise)
          : body.codCollected != null && Number.isFinite(Number(body.codCollected))
            ? toPaise(Number(body.codCollected))
            : order.payment.amount
      codCollectedForLedger = collected
      const mismatch = collected !== order.payment.amount
      await tx.paymentTransaction.create({
        data: {
          paymentId: order.payment.id,
          type: 'COD_COLLECTION',
          amountPaise: collected,
          status: mismatch ? 'MISMATCH' : 'SUCCESS',
          gatewayRef: `COD-${order.orderCode}`,
        },
      })
      if (!mismatch) {
        await tx.payment.update({
          where: { id: order.payment.id },
          data: { status: 'SUCCESS', transactionId: `COD-${order.orderCode}` },
        })
      } else {
        await tx.auditLog.create({
          data: {
            actorId: session.userId,
            actorRole: session.role,
            action: 'COD_MISMATCH',
            resourceType: 'Order',
            resourceId: id,
            metadata: JSON.stringify({
              orderCode: order.orderCode,
              expectedPaise: Number(order.payment.amount),
              collectedPaise: Number(collected),
            }),
          },
        })
      }
    }

    return await tx.order.findUnique({
      where: { id },
      include: {
        items: { include: { medicine: true } },
        patient: { include: { user: { select: safeUserSelect } } },
        pharmacy: { select: { id: true, name: true, address: true, pincode: true, city: true } },
        payment: { select: { id: true, amount: true, method: true, status: true, currency: true } },
        delivery: { select: { id: true, orderId: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true } }, // otp excluded from response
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

  // Payout + COD ledger (idempotent; schema-pending defers, never
  // blocks the delivered transition). Also stamp OTP verification.
  if (nextStatus === 'DELIVERED') {
    await dbx.delivery
      .update({ where: { orderId: id }, data: { otpVerifiedAt: new Date(), otpAttempts: 0 } })
      .catch((err: unknown) => {
        if (!isSchemaPendingError(err)) log.error({ msg: '[delivery.status] otpVerifiedAt failed:', err: err })
      })
    const ledger = await recordDeliveryLedger({
      deliveryId: order.delivery.id,
      orderId: id,
      partnerId: order.delivery.partnerId,
      pharmacyGeo: { latitude: order.pharmacy?.latitude, longitude: order.pharmacy?.longitude },
      patientGeo: { latitude: (order.patient as any)?.latitude, longitude: (order.patient as any)?.longitude },
      isCod: order.payment?.method === 'COD',
      codExpectedPaise: order.payment?.method === 'COD' ? order.payment.amount : null,
      codCollectedPaise:
        order.payment?.method === 'COD'
          ? codCollectedForLedger ?? order.payment.amount
          : null,
    })
    if (!ledger.recorded) {
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'DELIVERY_LEDGER_DEFERRED',
          resourceType: 'Order',
          resourceId: id,
          metadata: JSON.stringify({ orderCode: order.orderCode, reason: ledger.reason }),
        },
      }).catch(() => undefined)
    }
  }

  // Referral reward on first delivered order — real wallet credit.
  if (nextStatus === 'DELIVERED' && order.patientId) {
    try {
      const referral = await db.referral.findFirst({
        where: { referredUserId: order.patient.userId, status: 'REGISTERED' },
      })
      if (referral) {
        const deliveredOrders = await db.order.count({
          where: { patientId: order.patientId, status: 'DELIVERED' },
        })
        if (deliveredOrders === 1) {
          await db.$transaction(async (tx: any) => {
            const claimed = await tx.referral.updateMany({
              where: { id: referral.id, status: 'REGISTERED' },
              data: { status: 'REWARDED', completedAt: new Date() },
            })
            if (claimed.count !== 1) return
            await creditWallet(
              {
                userId: referral.referrerId,
                amountPaise: referral.rewardAmount,
                idempotencyKey: `referral:${referral.id}`,
                type: 'CREDIT',
                referenceType: 'REFERRAL',
                referenceId: referral.id,
                description: 'Referral reward — first delivered order',
              },
              tx,
            )
          })
          await db.notification.create({
            data: {
              userId: referral.referrerId,
              type: 'REFERRAL_REWARDED',
              title: 'Referral Reward Earned!',
              message: `Your referral received their first order. ${formatINR(referral.rewardAmount)} wallet credit added.`,
              data: JSON.stringify({ referralId: referral.id }),
            },
          })
        }
      }
    } catch (e: any) {
      log.error({ msg: '[delivery.updateStatus] referral reward failed:', err: e?.message })
    }
  }

  if (nextStatus === 'DELIVERED') void emitEvent({ event: 'order_delivered', aggregateType: 'order', aggregateId: updated?.id ?? id, metadata: { status: 'DELIVERED' } })
  return ok({ order: updated, deliveryStatus: nextStatus })
}

export const POST = withObservability({ name: 'delivery.orders.updateStatus' }, updateDeliveryStatusHandler)
