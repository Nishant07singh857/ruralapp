import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import {
  createRazorpayOrder,
  verifyCheckoutSignature,
  isRazorpayConfigured,
  PaymentNotConfigured,
  RazorpayError,
} from '@/lib/payments/razorpay'
import { emitEvent, amountBucketPaise } from '@/lib/analytics'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import {
  validateActivationPeriodEnd, validatePaymentNotConsumed,
} from '@/lib/subscription-lifecycle'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postHandlerBodySchema = z.object({
  subscriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
})

const putHandlerBodySchema = z.object({
  subscriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpayOrderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpayPaymentId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpaySignature: z.string().max(4096).nullable().optional(),
})


export const runtime = 'nodejs'

// Subscription billing via Razorpay (one-time Checkout order per cycle;
// auto-renew mandates are out of scope — autoRenew stays false).
// POST /api/v1/subscriptions/checkout  { subscriptionId }
//   Creates a Razorpay order for the caller's own PAST_DUE subscription.
//   Amount always from the DB row (paise); client amounts ignored.
// PUT  /api/v1/subscriptions/checkout
//   { subscriptionId, razorpayOrderId, razorpayPaymentId, razorpaySignature }
//   Verifies the checkout signature AND re-fetches the Razorpay order
//   server-side to confirm amount + notes.subscriptionId binding before
//   activating (a signature alone doesn't prove WHICH amount was paid).
//   The razorpayPaymentId is consumed exactly once (unique column):
//   replaying it for a later cycle or another subscription fails. An
//   already-ACTIVE row only replays success for the SAME consumed payment
//   after signature + gateway verification.
// Fail closed: 503 when Razorpay env keys are not configured. The
// subscription is never activated without a verified captured payment.

async function ownSubscription(req: NextRequest, subscriptionId: string) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'SUPER_ADMIN'])
  if (!session) return { session: null, subscription: null }
  const subscription = await db.subscription.findUnique({ where: { id: subscriptionId } })
  if (!subscription || (subscription.userId !== session.userId && session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN')) {
    return { session, subscription: null }
  }
  return { session, subscription }
}

async function postHandler(req: NextRequest) {
  if (!isRazorpayConfigured()) {
    return fail({ code: 'PAYMENT_NOT_CONFIGURED', message: 'Online payments are not configured' }, 503)
  }
  const parsedBody = await parseBody(req, postHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const subscriptionId = String(body.subscriptionId || '')
  if (!subscriptionId) return badRequest('subscriptionId required')

  const { session, subscription } = await ownSubscription(req, subscriptionId)
  if (!session) return badRequest('Authentication required')
  if (!subscription) return notFound('Subscription not found')
  if (subscription.status === 'ACTIVE') return badRequest('Subscription is already active')
  if (subscription.status !== 'PAST_DUE') return badRequest(`Subscription is ${subscription.status}`)
  if (subscription.amount <= 0n) return badRequest('Subscription amount is zero')

  try {
    const order = await createRazorpayOrder({
      amountPaise: subscription.amount,
      receipt: `sub_${subscription.id}`.slice(0, 40),
      notes: { subscriptionId: subscription.id, plan: subscription.plan, kind: 'subscription' },
    })
    return ok({
      razorpayOrderId: order.id,
      amountPaise: Number(order.amountPaise),
      currency: order.currency,
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID,
      subscriptionId: subscription.id,
      plan: subscription.plan,
      paymentCycle: subscription.paymentCycle,
    })
  } catch (err) {
    if (err instanceof PaymentNotConfigured) {
      return fail({ code: err.code, message: 'Online payments are not configured' }, 503)
    }
    if (err instanceof RazorpayError) {
      return fail({ code: err.code, message: 'Payment gateway error, please retry' }, 502)
    }
    throw err
  }
}

async function fetchRazorpayOrder(orderId: string): Promise<any | null> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim()
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!keyId || !keySecret) return null
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}` },
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) return null
  return res.json().catch(() => null)
}

async function putHandler(req: NextRequest) {
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!secret || !isRazorpayConfigured()) {
    return fail({ code: 'PAYMENT_NOT_CONFIGURED', message: 'Online payments are not configured' }, 503)
  }
  const parsedBody = await parseBody(req, putHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const subscriptionId = String(body.subscriptionId || '')
  const razorpayOrderId = String(body.razorpayOrderId || '')
  const razorpayPaymentId = String(body.razorpayPaymentId || '')
  const razorpaySignature = String(body.razorpaySignature || '')
  if (!subscriptionId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return badRequest('subscriptionId, razorpayOrderId, razorpayPaymentId and razorpaySignature required')
  }

  const { session, subscription } = await ownSubscription(req, subscriptionId)
  if (!session) return badRequest('Authentication required')
  if (!subscription) return notFound('Subscription not found')
  if (subscription.status !== 'PAST_DUE' && subscription.status !== 'ACTIVE') {
    return badRequest(`Subscription is ${subscription.status}`)
  }

  const valid = verifyCheckoutSignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    secret,
  })
  if (!valid) return badRequest('Invalid payment signature', 'INVALID_SIGNATURE')

  // Bind payment to THIS subscription + amount via the gateway record.
  const gatewayOrder = await fetchRazorpayOrder(razorpayOrderId)
  if (
    !gatewayOrder ||
    gatewayOrder.notes?.subscriptionId !== subscription.id ||
    BigInt(gatewayOrder.amount ?? 0) !== subscription.amount ||
    (gatewayOrder.amount_paid != null && BigInt(gatewayOrder.amount_paid) !== subscription.amount) ||
    gatewayOrder.status !== 'paid'
  ) {
    return badRequest('Payment does not match this subscription', 'PAYMENT_MISMATCH')
  }

  // Payment consumption: this payment id funds one activation ever.
  const consumedBy = await (db.subscription as any).findFirst({
    where: { consumedRazorpayPaymentId: razorpayPaymentId },
    select: { id: true, status: true },
  })
  if (subscription.status === 'ACTIVE') {
    if (consumedBy?.id === subscription.id) {
      return ok({ status: 'ACTIVE', subscription, idempotentReplay: true })
    }
    return badRequest('Subscription is already active', 'ALREADY_ACTIVE')
  }
  if (consumedBy) {
    return badRequest(
      'This payment has already been used to activate a subscription cycle',
      'PAYMENT_ALREADY_CONSUMED',
    )
  }
  const consumeGuard = validatePaymentNotConsumed(
    (subscription as any).consumedRazorpayPaymentId, razorpayPaymentId,
  )
  if (consumeGuard) return badRequest(consumeGuard.message, consumeGuard.code)

  const days = subscription.paymentCycle === 'YEARLY' ? 365 : 30
  const now = new Date()
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000)
  const expiryGuard = validateActivationPeriodEnd(expiresAt, now)
  if (expiryGuard) return badRequest(expiryGuard.message, expiryGuard.code)
  let claimed: any
  try {
    claimed = await (db.subscription as any).updateMany({
      // CAS: still PAST_DUE and this payment not already consumed by this row;
      // the unique column atomically blocks consumption by any other row.
      where: {
        id: subscription.id, status: 'PAST_DUE',
        OR: [
          { consumedRazorpayPaymentId: null },
          { consumedRazorpayPaymentId: { not: razorpayPaymentId } },
        ],
      },
      data: {
        status: 'ACTIVE',
        startedAt: now,
        expiresAt,
        autoRenew: false,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        graceEndsAt: null,
        lastPaymentAt: now,
        consumedRazorpayPaymentId: razorpayPaymentId,
      },
    })
  } catch (e: any) {
    if (e?.code === 'P2002') {
      return badRequest(
        'This payment has already been used to activate a subscription cycle',
        'PAYMENT_ALREADY_CONSUMED',
      )
    }
    throw e
  }
  if (claimed.count !== 1) {
    return badRequest(
      'This payment has already been used or the subscription changed; reload and retry',
      'PAYMENT_ALREADY_CONSUMED',
    )
  }
  {
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'SUBSCRIPTION_PAID',
        resourceType: 'Subscription',
        resourceId: subscription.id,
        metadata: JSON.stringify({ plan: subscription.plan, paymentCycle: subscription.paymentCycle, razorpayPaymentId }),
      },
    }).catch(() => {})
    void emitEvent({
      event: 'subscription_paid',
      aggregateType: 'subscription',
      aggregateId: subscription.id,
      actorId: session.userId,
      metadata: { plan: subscription.plan, paymentCycle: subscription.paymentCycle, amountBucketPaise: amountBucketPaise(subscription.amount) },
    })
  }
  const updated = await db.subscription.findUnique({ where: { id: subscription.id } })
  return ok({ status: updated?.status, subscription: updated, idempotentReplay: false })
}

export const POST = withObservability({ name: 'subscriptions.checkout.create' }, postHandler)
export const PUT = withObservability({ name: 'subscriptions.checkout.verify' }, putHandler)
