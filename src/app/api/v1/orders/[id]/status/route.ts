import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { safeUserSelect } from '@/lib/safe-user'
import { formatINR, toPaise } from '@/lib/money'
import { isGateBlocking } from '@/lib/schedule-gate'
import { licenceBlockReason, pharmacyPublicSelect } from '@/lib/licence'
import { releaseStock, consumeStock } from '@/lib/stock'
import { creditWallet } from '@/lib/wallet'
import { ROLES } from '@/lib/constants'
import { coldChainRequirement, coldChainDispatchBlockReason } from '@/lib/cold-chain'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema, numericSchema, paiseSchema, scalarSchema } from '@/lib/validation'

const updateStatusHandlerBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  codCollectedPaise: paiseSchema.nullable().optional(),
  codCollected: numericSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  markPaid: scalarSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const updateStatusHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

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

// POST /api/v1/orders/[id]/status  Body: { status, notes?, codCollectedPaise? }
//
// Payment is NEVER client-asserted: markPaid is ignored. Non-COD payments
// become SUCCESS only via the signature-verified Razorpay webhook
// (/payments/webhook). COD: DELIVERED by the assigned delivery partner,
// the fulfilling pharmacy (pickup) or an admin records cash collection;
// codCollectedPaise (optional) is reconciled against the order total — a
// mismatch leaves the payment PENDING and writes a MISMATCH ledger row +
// audit instead of claiming full payment.
//
// Schedule gate: while gateStatus is PENDING/REJECTED, only CANCELLED /
// REJECTED transitions are allowed; confirming/dispensing requires
// pharmacist approval (PATCH /orders/[id]/gate).
//
// Stock: CANCELLED/REJECTED releases the reservation; PREPARING (dispensing)
// consumes it. Referral reward on first DELIVERED order is a real wallet
// ledger credit (src/lib/wallet.ts), idempotent per referral.
async function updateStatusHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, updateStatusHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN', 'PATIENT', 'DELIVERY_PARTNER'])
  if (!session) return badRequest('Authentication required')

  const parsedBody = await parseBody(req, updateStatusHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const nextStatus = body.status
  const order = await db.order.findUnique({
    where: { id },
    include: { patient: { include: { user: { select: safeUserSelect } } }, pharmacy: true, payment: true, delivery: true },
  })
  if (!order) return notFound('Order not found')

  // ---------- OWNERSHIP ----------
  if (session.role === ROLES.PATIENT) {
    let patientId = session.patientId
    if (!patientId) {
      const patient = await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } })
      patientId = patient?.id
    }
    if (!patientId || order.patientId !== patientId) return notFound('Order not found')
    if (nextStatus !== 'CANCELLED') return badRequest('Patients can only cancel')
  } else if (session.role === ROLES.PHARMACIST || session.role === ROLES.PHARMACY_ADMIN) {
    let ownPharmacy =
      session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!ownPharmacy) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      ownPharmacy = !!member
    }
    if (!ownPharmacy) return notFound('Order not found')
  } else if (session.role === ROLES.DELIVERY_PARTNER) {
    if (!order.delivery || order.delivery.partnerId !== session.userId) {
      return notFound('Order not found')
    }
  }

  const allowed = ALLOWED[order.status] || []
  if (!allowed.includes(nextStatus)) {
    return badRequest(`Cannot transition from ${order.status} to ${nextStatus}`)
  }

  // ---------- SCHEDULE GATE ----------
  if (isGateBlocking(order.gateStatus) && !['CANCELLED', 'REJECTED'].includes(nextStatus)) {
    return badRequest(
      `Order is blocked by the Schedule H/H1 gate (gateStatus=${order.gateStatus}); ` +
        'a pharmacist of this pharmacy must approve it first',
      'GATE_PENDING',
    )
  }

  // ---------- LICENCE (dispensing requires a currently-valid licence) ----------
  if (['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(nextStatus)) {
    const block = licenceBlockReason(order.pharmacy, 'Pharmacy')
    if (block) return badRequest(block)
  }

  // Cold chain (180d): flagged medicines need valid range, no quarantine,
  // and DISPATCH evidence before OUT_FOR_DELIVERY. Pre-migration (columns
  // absent) the item query fails and dispatch proceeds as before — the
  // migration ships with this code, so post-deploy the gate is live.
  if (['READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(nextStatus)) {
    try {
      const items = await (db as any).orderItem.findMany({ where: { orderId: id }, include: { medicine: true } })
      const evidence = await (db as any).coldChainEvidence.findMany({ where: { orderId: id, checkpoint: 'DISPATCH' } }).catch(() => [])
      const quarantines = await (db as any).coldChainQuarantine.findMany({ where: { orderId: id, status: { in: ['QUARANTINED', 'DISCARDED'] } } }).catch(() => [])
      const block = coldChainDispatchBlockReason(
        items.map((i: any) => ({
          name: i.medicine?.name || i.name,
          requirement: coldChainRequirement(i.medicine),
          quarantineStatus: quarantines[0]?.status ?? null,
          hasDispatchEvidence: evidence.length > 0,
        })),
        { requireDispatchEvidence: nextStatus === 'OUT_FOR_DELIVERY' },
      )
      if (block) return badRequest(block, 'COLD_CHAIN_BLOCKED')
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/requiresColdChain|storageMinC|column|does not exist/i.test(msg)) throw e
      console.warn('[cold-chain] pre-migration schema; dispatch gate skipped')
    }
  }

  // COD reconciliation inputs (paise; legacy codCollected is rupees).
  let codCollectedPaise: bigint | null = null
  if (body.codCollectedPaise != null) {
    if (!Number.isSafeInteger(body.codCollectedPaise) || body.codCollectedPaise < 0) {
      return badRequest('Invalid codCollectedPaise')
    }
    codCollectedPaise = BigInt(body.codCollectedPaise)
  } else if (body.codCollected != null && Number.isFinite(Number(body.codCollected))) {
    codCollectedPaise = toPaise(Number(body.codCollected))
  }
  let codMismatch = false

  await db.$transaction(async (tx: any) => {
    await tx.order.update({ where: { id }, data: { status: nextStatus } })
    await tx.orderStatusHistory.create({
      data: { orderId: id, status: nextStatus, notes: body.notes || null, actorId: session.userId },
    })

    if (['CANCELLED', 'REJECTED'].includes(nextStatus)) {
      await releaseStock(tx, { orderId: id, actorId: session.userId })
    }
    if (['PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(nextStatus)) {
      await consumeStock(tx, { orderId: id, actorId: session.userId })
    }

    // COD collection at handover.
    if (
      nextStatus === 'DELIVERED' &&
      order.payment &&
      order.payment.method === 'COD' &&
      order.payment.status === 'PENDING' &&
      [ROLES.DELIVERY_PARTNER, ROLES.PHARMACIST, ROLES.PHARMACY_ADMIN, ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(session.role as any)
    ) {
      const expected = order.payment.amount
      const collected = codCollectedPaise ?? expected
      codMismatch = collected !== expected
      await tx.paymentTransaction.create({
        data: {
          paymentId: order.payment.id,
          type: 'COD_COLLECTION',
          amountPaise: collected,
          status: codMismatch ? 'MISMATCH' : 'SUCCESS',
          gatewayRef: `COD-${order.orderCode}`,
        },
      })
      if (!codMismatch) {
        await tx.payment.update({
          where: { orderId: id },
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
              expectedPaise: Number(expected),
              collectedPaise: Number(collected),
            }),
          },
        })
      }
    }

    if (['CANCELLED', 'FAILED', 'REJECTED'].includes(nextStatus) && order.payment?.status === 'SUCCESS') {
      // Captured money is refunded via POST /payments/refund (gateway or
      // wallet); here we only flag it — never claim REFUNDED prematurely.
      await tx.payment.update({ where: { orderId: id }, data: { status: 'REFUND_PENDING' } })
      await tx.paymentTransaction.create({
        data: {
          paymentId: order.payment.id,
          type: 'REFUND_REQUESTED',
          amountPaise: order.payment.amount,
          status: 'PENDING',
        },
      })
    }

    if (nextStatus === 'OUT_FOR_DELIVERY' && order.delivery) {
      await tx.delivery.update({ where: { orderId: id }, data: { status: 'PICKED_UP' } })
    }
    if (nextStatus === 'DELIVERED' && order.delivery) {
      await tx.delivery.update({ where: { orderId: id }, data: { status: 'DELIVERED' } })
    }
  })

  if (codMismatch && order.pharmacy?.userId) {
    await db.notification.create({
      data: {
        userId: order.pharmacy.userId,
        type: 'COD_MISMATCH',
        title: 'COD amount mismatch',
        message: `Order ${order.orderCode}: collected amount does not match the order total. Payment left pending for reconciliation.`,
        data: JSON.stringify({ orderId: id }),
      },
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
  await relay({ channel: channels.order(id), event: events.ORDER_STATUS, payload: { orderId: id, status: nextStatus } })

  // ---------- REFERRAL REWARD (real wallet credit) ----------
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
          const rewardPaise = referral.rewardAmount // paise (default 5000 = Rs50)
          await db.$transaction(async (tx: any) => {
            const claimed = await tx.referral.updateMany({
              where: { id: referral.id, status: 'REGISTERED' },
              data: { status: 'REWARDED', completedAt: new Date() },
            })
            if (claimed.count !== 1) return
            await creditWallet(
              {
                userId: referral.referrerId,
                amountPaise: rewardPaise,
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
              message: `Your referral placed and received their first order. ${formatINR(rewardPaise)} wallet credit added to your account.`,
              data: JSON.stringify({ referralId: referral.id, rewardPaise: Number(rewardPaise) }),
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
                rewardPaise: Number(rewardPaise),
              }),
            },
          })
        } else if (deliveredOrders > 1) {
          await db.referral.update({ where: { id: referral.id }, data: { status: 'ELIGIBLE' } })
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
      metadata: JSON.stringify({
        orderCode: order.orderCode, from: order.status, to: nextStatus,
        gateStatus: order.gateStatus, codMismatch,
        markPaidIgnored: !!body.markPaid,
      }),
    },
  })

  const updated = await db.order.findUnique({
    where: { id },
    include: {
      items: { include: { medicine: true } },
      patient: { include: { user: { select: safeUserSelect } } },
      pharmacy: { select: pharmacyPublicSelect },
      payment: {
        select: { id: true, amount: true, method: true, status: true, currency: true, razorpayOrderId: true, createdAt: true, updatedAt: true },
      },
      delivery: {
        select: { id: true, partnerId: true, partnerName: true, partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true },
      },
      statusHistory: { orderBy: { createdAt: 'asc' } },
    },
  })
  return ok({ order: updated, codMismatch })
}

export const POST = withObservability({ name: 'orders.updateStatus' }, updateStatusHandler)
