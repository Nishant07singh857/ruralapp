import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyWebhookSignature } from '@/lib/payments/razorpay'
import {
  GRACE_DAYS,
  mapRazorpaySubscriptionEvent,
  periodEndFallback,
} from '@/lib/subscription-lifecycle'
import { z } from 'zod'
import { validateInput } from '@/lib/validation'

export const runtime = 'nodejs'

// POST /api/v1/subscriptions/webhook — Razorpay SUBSCRIPTION events
// (subscription.authenticated/activated/charged/pending/halted/cancelled/
// completed/paused/resumed). Point the Razorpay dashboard webhook for
// subscription events here; payment/order events keep going to
// /api/v1/payments/webhook. Same authenticity contract: HMAC over the RAW
// body with RAZORPAY_WEBHOOK_SECRET, fail closed when unset, idempotent
// via PaymentWebhookEvent unique (provider, eventId).
//
// Local row lookup: providerSubscriptionId first, then notes.subscriptionId
// (binding we set at creation). subscription.charged additionally checks
// the payment entity amount against the DB row amount (paise) before
// activating — a mismatched charge is audited, never activated.
// New Subscription columns (providerSubscriptionId etc.) land with the
// 90-day schema migration (B-care.md); writes go through `as any` data so
// this compiles pre-migration. Do NOT enable the dashboard webhook until
// the migration is applied, or provider-id writes will fail (event stays
// unprocessed and Razorpay retries — safe, but noisy).
const payloadSchema = z.looseObject({
  event: z.string().max(100).optional(),
  payload: z.looseObject({
    subscription: z.looseObject({ entity: z.looseObject({ id: z.string().max(128).optional() }).optional() }).optional(),
    payment: z.looseObject({
      entity: z.looseObject({
        id: z.string().max(128).optional(),
        amount: z.number().int().min(0).optional(),
      }).optional(),
    }).optional(),
  }).optional(),
})

export async function POST(req: NextRequest) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim()
  if (!secret) {
    return NextResponse.json(
      { success: false, error: { code: 'WEBHOOK_NOT_CONFIGURED', message: 'Webhook secret not configured' } },
      { status: 503 },
    )
  }
  const rawBody = await req.text()
  const signature = req.headers.get('x-razorpay-signature') || ''
  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { success: false, error: { code: 'INVALID_SIGNATURE', message: 'Invalid webhook signature' } },
      { status: 400 },
    )
  }
  let payload: any
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_JSON', message: 'Invalid JSON' } },
      { status: 400 },
    )
  }
  const parsed = validateInput(payloadSchema, payload)
  if (!parsed.ok) return parsed.response

  const mapped = mapRazorpaySubscriptionEvent(payload)
  const eventId =
    req.headers.get('x-razorpay-event-id') ||
    `${payload.event || 'subscription'}:${mapped.providerSubscriptionId || 'unknown'}`

  let webhookEvent = await db.paymentWebhookEvent.findUnique({
    where: { provider_eventId: { provider: 'razorpay', eventId } },
  })
  if (webhookEvent?.processed) return NextResponse.json({ success: true, duplicate: true })
  if (!webhookEvent) {
    try {
      webhookEvent = await db.paymentWebhookEvent.create({
        data: { provider: 'razorpay', eventId, payload: rawBody, processed: false },
      })
    } catch (e: any) {
      if (e?.code === 'P2002') return NextResponse.json({ success: true, duplicate: true })
      throw e
    }
  }

  const subDb = db.subscription as any
  let sub: any = null
  if (mapped.providerSubscriptionId) {
    sub = await subDb.findFirst({ where: { providerSubscriptionId: mapped.providerSubscriptionId } })
  }
  if (!sub && mapped.localSubscriptionId) {
    sub = await subDb.findUnique({ where: { id: mapped.localSubscriptionId } })
  }
  if (!sub) {
    await db.paymentWebhookEvent.update({ where: { id: webhookEvent.id }, data: { processed: true } })
    await db.auditLog.create({
      data: {
        action: 'SUBSCRIPTION_WEBHOOK_UNKNOWN',
        resourceType: 'PaymentWebhookEvent',
        resourceId: webhookEvent.id,
        metadata: JSON.stringify({ event: payload.event, eventId, providerSubscriptionId: mapped.providerSubscriptionId }),
      },
    }).catch(() => {})
    return NextResponse.json({ success: true, unknownSubscription: true })
  }

  const now = new Date()
  const paymentEntity = payload.payload?.payment?.entity
  const chargedAmountPaise =
    payload.event === 'subscription.charged' && paymentEntity?.amount != null
      ? BigInt(paymentEntity.amount)
      : null

  await db.$transaction(async (tx: any) => {
    const data: any = {}
    if (mapped.providerSubscriptionId && !sub.providerSubscriptionId) {
      data.providerSubscriptionId = mapped.providerSubscriptionId
    }
    switch (mapped.action) {
      case 'ACTIVATE': {
        if (chargedAmountPaise != null && chargedAmountPaise !== sub.amount) {
          await tx.auditLog.create({
            data: {
              action: 'SUBSCRIPTION_AMOUNT_MISMATCH',
              resourceType: 'Subscription',
              resourceId: sub.id,
              metadata: JSON.stringify({
                event: payload.event, eventId,
                expectedPaise: Number(sub.amount),
                chargedPaise: Number(chargedAmountPaise),
              }),
            },
          })
          break // never activate on a mismatched charge
        }
        data.status = 'ACTIVE'
        data.autoRenew = sub.cancelAtPeriodEnd ? false : true
        data.expiresAt = mapped.currentPeriodEnd ?? periodEndFallback(now, sub.paymentCycle)
        data.graceEndsAt = null
        data.dunningAttempts = 0
        data.nextRetryAt = null
        if (payload.event === 'subscription.charged') data.lastPaymentAt = now
        break
      }
      case 'PAST_DUE': {
        // Only a previously-paid subscription enters grace; a first-cycle
        // pending stays PAST_DUE with no entitlement (expiresAt null).
        data.status = 'PAST_DUE'
        if (sub.expiresAt) {
          data.graceEndsAt = new Date(
            new Date(sub.expiresAt).getTime() + GRACE_DAYS * 86400_000,
          )
        }
        break
      }
      case 'CANCELLED':
        data.status = 'CANCELLED'
        data.autoRenew = false
        data.cancelAtPeriodEnd = false
        data.cancelledAt = now
        break
      case 'EXPIRED':
        data.status = 'EXPIRED'
        data.autoRenew = false
        break
      case 'PAUSED':
        data.status = 'PAUSED'
        break
      default:
        break // IGNORE: audit only
    }
    if (Object.keys(data).length) {
      await tx.subscription.update({ where: { id: sub.id }, data })
    }
    await tx.auditLog.create({
      data: {
        action: 'SUBSCRIPTION_WEBHOOK',
        resourceType: 'Subscription',
        resourceId: sub.id,
        metadata: JSON.stringify({ event: payload.event, eventId, action: mapped.action, from: sub.status, to: data.status ?? sub.status }),
      },
    })
    await tx.paymentWebhookEvent.update({ where: { id: webhookEvent!.id }, data: { processed: true } })
  })

  return NextResponse.json({ success: true, action: mapped.action })
}
