import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyWebhookSignature } from '@/lib/payments/razorpay'
import { relay, channels, events } from '@/lib/realtime'
import { formatINR } from '@/lib/money'
import { z } from 'zod'
import { validateInput } from '@/lib/validation'
import { webhookCaptureDecision } from '@/lib/order-security'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// Shape check for the (already signature-verified) Razorpay payload.
// Loose objects: unknown events/fields pass through untouched so a new
// Razorpay event type never breaks ingestion; wrong TYPES are rejected.
const webhookEntitySchema = z.looseObject({
  id: z.string().max(128).optional(),
  order_id: z.string().max(128).optional(),
  payment_id: z.string().max(128).optional(),
  amount: z.number().int().min(0).optional(),
  amount_paid: z.number().int().min(0).optional(),
})
const webhookPayloadSchema = z.looseObject({
  event: z.string().max(100).optional(),
  payload: z.looseObject({
    payment: z.looseObject({ entity: webhookEntitySchema.optional() }).optional(),
    refund: z.looseObject({ entity: webhookEntitySchema.optional() }).optional(),
    order: z.looseObject({ entity: webhookEntitySchema.optional() }).optional(),
  }).optional(),
})

// POST /api/v1/payments/webhook — Razorpay webhook (no session auth;
// authenticity is the HMAC signature over the RAW body with
// RAZORPAY_WEBHOOK_SECRET). Fail closed when the secret is unset.
//
// Idempotent via PaymentWebhookEvent unique (provider, eventId): the
// event id comes from the x-razorpay-event-id header, falling back to
// `${event}:${entity.id}`. A processed event replays as a no-op; an
// unprocessed one (previous attempt failed) is reprocessed on retry.
//
// payment.captured / order.paid -> Payment SUCCESS (amount must match the
// DB amount exactly, else flagged and left PENDING), payment.failed ->
// FAILED (never downgrades SUCCESS), refund.* -> REFUNDED/PARTIAL_REFUND
// with a ledger row keyed by the refund id.
async function POSTHandler(req: NextRequest) {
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
  const parsedPayload = validateInput(webhookPayloadSchema, payload)
  if (!parsedPayload.ok) return parsedPayload.response
  const event: string = payload.event || ''
  const entity =
    payload.payload?.payment?.entity ||
    payload.payload?.refund?.entity ||
    payload.payload?.order?.entity ||
    {}
  const eventId =
    req.headers.get('x-razorpay-event-id') || `${event}:${entity.id || 'unknown'}`

  let webhookEvent = await db.paymentWebhookEvent.findUnique({
    where: { provider_eventId: { provider: 'razorpay', eventId } },
  })
  if (webhookEvent?.processed) {
    return NextResponse.json({ success: true, duplicate: true })
  }
  if (!webhookEvent) {
    try {
      webhookEvent = await db.paymentWebhookEvent.create({
        data: { provider: 'razorpay', eventId, payload: rawBody, processed: false },
      })
    } catch (e: any) {
      if (e?.code === 'P2002') {
        // Concurrent delivery of the same event: only ack if the winner
        // already processed it; otherwise ask Razorpay to retry so the
        // event is never acked-and-lost.
        const existing = await db.paymentWebhookEvent.findUnique({
          where: { provider_eventId: { provider: 'razorpay', eventId } },
        })
        if (existing?.processed) return NextResponse.json({ success: true, duplicate: true })
        return NextResponse.json(
          { success: false, error: { code: 'WEBHOOK_IN_PROGRESS', message: 'Event is being processed; retry' } },
          { status: 503 },
        )
      }
      throw e
    }
  }

  // Locate the payment.
  const razorpayOrderId: string | undefined =
    entity.order_id || (event === 'order.paid' ? entity.id : undefined)
  const razorpayPaymentId: string | undefined =
    event.startsWith('refund.') ? entity.payment_id : entity.id
  let payment: any = null
  if (razorpayOrderId) {
    payment = await db.payment.findUnique({
      where: { razorpayOrderId },
      include: { order: { include: { patient: { select: { userId: true } }, pharmacy: { select: { userId: true } } } } },
    })
  }
  if (!payment && razorpayPaymentId) {
    payment = await db.payment.findUnique({
      where: { razorpayPaymentId },
      include: { order: { include: { patient: { select: { userId: true } }, pharmacy: { select: { userId: true } } } } },
    })
  }

  if (!payment) {
    // Unknown payment (e.g. capture webhook racing create-order's DB
    // write): persist for reconciliation — the PaymentWebhookEvent row
    // stays processed=false (the queue record) plus an audit row — and
    // return 503 so Razorpay retries; a later retry reprocesses once
    // the payment row exists. Never acked-and-lost.
    await db.auditLog.create({
      data: {
        action: 'PAYMENT_WEBHOOK_UNKNOWN_PAYMENT',
        resourceType: 'PaymentWebhookEvent',
        resourceId: webhookEvent.id,
        metadata: JSON.stringify({
          event, eventId, razorpayOrderId, razorpayPaymentId,
          reconciliation: 'PENDING', webhookEventId: webhookEvent.id,
        }),
      },
    }).catch(() => undefined)
    return NextResponse.json(
      { success: false, unknownPayment: true, error: { code: 'UNKNOWN_PAYMENT', message: 'Payment not found yet; event persisted for reconciliation, retry' } },
      { status: 503 },
    )
  }

  const entityAmountPaise: bigint | null =
    entity.amount != null ? BigInt(entity.amount) : null

  let captureOutcome: string | null = null
  await db.$transaction(async (tx: any) => {
    if (event === 'payment.captured' || event === 'order.paid') {
      // Missing amount FAILS: order.paid without amount_paid (and
      // captured without amount) is never treated as the DB amount.
      const capturedAmount: bigint | null =
        event === 'order.paid'
          ? entity.amount_paid != null
            ? BigInt(entity.amount_paid)
            : entityAmountPaise
          : entityAmountPaise
      const decision = webhookCaptureDecision({
        capturedAmountPaise: capturedAmount,
        expectedAmountPaise: payment.amount,
        currentStatus: payment.status,
      })
      captureOutcome = decision
      if (decision === 'MISSING_AMOUNT' || decision === 'AMOUNT_MISMATCH' || decision === 'REFUNDED_NO_RESURRECT') {
        await tx.auditLog.create({
          data: {
            action:
              decision === 'MISSING_AMOUNT' ? 'PAYMENT_AMOUNT_MISSING'
              : decision === 'AMOUNT_MISMATCH' ? 'PAYMENT_AMOUNT_MISMATCH'
              : 'PAYMENT_CAPTURE_AFTER_REFUND',
            resourceType: 'Payment',
            resourceId: payment.id,
            metadata: JSON.stringify({
              event, eventId, decision,
              expectedPaise: Number(payment.amount),
              capturedPaise: capturedAmount != null ? Number(capturedAmount) : null,
              paymentStatus: payment.status,
              reconciliation: 'FLAGGED',
            }),
          },
        })
      } else if (decision === 'SUCCESS') {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: 'SUCCESS',
            razorpayPaymentId: razorpayPaymentId || payment.razorpayPaymentId,
            transactionId: razorpayPaymentId || payment.transactionId,
            ...(entity.method ? { method: String(entity.method).toUpperCase() } : {}),
          },
        })
        await tx.paymentTransaction.create({
          data: {
            paymentId: payment.id,
            type: 'CAPTURE',
            amountPaise: payment.amount,
            status: 'SUCCESS',
            gatewayRef: razorpayPaymentId || razorpayOrderId || eventId,
          },
        })
      }
    } else if (event === 'payment.failed') {
      if (payment.status === 'PENDING') {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'FAILED', razorpayPaymentId: razorpayPaymentId || payment.razorpayPaymentId },
        })
        await tx.paymentTransaction.create({
          data: {
            paymentId: payment.id,
            type: 'CAPTURE',
            amountPaise: entityAmountPaise ?? payment.amount,
            status: 'FAILED',
            gatewayRef: razorpayPaymentId || eventId,
          },
        })
      }
    } else if (event.startsWith('refund.')) {
      const refundId: string = entity.id
      const refundAmount = entityAmountPaise ?? 0n
      const refundStatus =
        event === 'refund.failed' || entity.status === 'failed'
          ? 'FAILED'
          : entity.status === 'processed'
            ? 'SUCCESS'
            : 'PENDING'
      const existingLedger = await tx.paymentTransaction.findFirst({
        where: { paymentId: payment.id, type: 'REFUND', gatewayRef: refundId },
      })
      if (existingLedger) {
        if (existingLedger.status !== refundStatus) {
          await tx.paymentTransaction.update({
            where: { id: existingLedger.id },
            data: { status: refundStatus },
          })
        }
      } else {
        await tx.paymentTransaction.create({
          data: {
            paymentId: payment.id,
            type: 'REFUND',
            amountPaise: refundAmount,
            status: refundStatus,
            gatewayRef: refundId,
          },
        })
      }
      const refunds = await tx.paymentTransaction.findMany({
        where: { paymentId: payment.id, type: 'REFUND', status: { in: ['SUCCESS', 'PENDING'] } },
        select: { amountPaise: true },
      })
      const totalRefunded = refunds.reduce((s: bigint, r: any) => s + r.amountPaise, 0n)
      if (totalRefunded >= payment.amount && payment.amount > 0n) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'REFUNDED' } })
        if (['CANCELLED', 'REJECTED', 'FAILED'].includes(payment.order.status)) {
          await tx.order.update({ where: { id: payment.orderId }, data: { status: 'REFUNDED' } })
        }
      } else if (totalRefunded > 0n) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'PARTIAL_REFUND' } })
      }
    }
    await tx.paymentWebhookEvent.update({
      where: { id: webhookEvent!.id },
      data: { processed: true },
    })
  })

  if (
    (event === 'payment.captured' || event === 'order.paid') &&
    captureOutcome === 'SUCCESS'
  ) {
    const patientUserId = payment.order?.patient?.userId
    if (patientUserId) {
      await db.notification.create({
        data: {
          userId: patientUserId,
          type: 'PAYMENT_SUCCESS',
          title: 'Payment Successful',
          message: `Payment of ${formatINR(payment.amount)} received for order ${payment.order.orderCode}.`,
          data: JSON.stringify({ orderId: payment.orderId }),
        },
      }).catch(() => null)
    }
    await relay({
      channel: channels.order(payment.orderId),
      event: events.ORDER_STATUS,
      payload: { orderId: payment.orderId, paymentStatus: 'SUCCESS' },
    })
  }

  return NextResponse.json({ success: true })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
