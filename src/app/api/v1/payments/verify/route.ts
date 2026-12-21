import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { verifyCheckoutSignature } from '@/lib/payments/razorpay'
import { relay, channels, events } from '@/lib/realtime'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import { verifyPaymentDecision } from '@/lib/order-security'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpayOrderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpayPaymentId: z.union([z.literal(''), idSchema]).nullable().optional(),
  razorpaySignature: z.string().max(4096).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/payments/verify
// Body: { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature }
// Verifies the Razorpay Checkout callback signature (HMAC of
// razorpayOrderId|razorpayPaymentId with the key secret) for the patient's
// own order and marks the payment SUCCESS. The webhook remains the
// authoritative reconciliation path; this gives immediate UX feedback and
// is idempotent with it.
async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const secret = process.env.RAZORPAY_KEY_SECRET?.trim()
  if (!secret) {
    return fail({ code: 'PAYMENT_NOT_CONFIGURED', message: 'Online payments are not configured' }, 503)
  }

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = body
  if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return badRequest('orderId, razorpayOrderId, razorpayPaymentId and razorpaySignature required')
  }

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { payment: true, patient: { select: { userId: true } }, pharmacy: { select: { userId: true } } },
  })
  if (!order || !order.payment) return notFound('Order not found')
  if (session.role === 'PATIENT' && order.patient?.userId !== session.userId) {
    return notFound('Order not found')
  }
  if (order.payment.razorpayOrderId !== razorpayOrderId) {
    return badRequest('Razorpay order does not match this order')
  }
  const valid = verifyCheckoutSignature({
    orderId: razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    secret,
  })
  if (!valid) return badRequest('Invalid payment signature', 'INVALID_SIGNATURE')

  // REFUNDED / PARTIAL_REFUND / REFUND_PENDING are reported as their
  // real status — never as SUCCESS (report §9.5).
  const decision = verifyPaymentDecision(order.payment.status)
  if (!decision.claimable) {
    return ok({ paymentStatus: decision.reportStatus, idempotentReplay: true })
  }

  let claimWon = false
  await db.$transaction(async (tx: any) => {
    const claimed = await tx.payment.updateMany({
      where: { id: order.payment!.id, status: { in: ['PENDING', 'FAILED'] } },
      data: {
        status: 'SUCCESS',
        razorpayPaymentId,
        razorpaySignature,
        transactionId: razorpayPaymentId,
      },
    })
    claimWon = claimed.count === 1
    if (claimed.count === 1) {
      await tx.paymentTransaction.create({
        data: {
          paymentId: order.payment!.id,
          type: 'CAPTURE',
          amountPaise: order.payment!.amount,
          status: 'SUCCESS',
          gatewayRef: razorpayPaymentId,
        },
      })
    }
  })

  if (!claimWon) {
    const fresh = await db.payment.findUnique({ where: { id: order.payment.id }, select: { status: true } })
    return ok({ paymentStatus: fresh?.status ?? order.payment.status, idempotentReplay: true })
  }
  await relay({
    channel: channels.order(order.id),
    event: events.ORDER_STATUS,
    payload: { orderId: order.id, paymentStatus: 'SUCCESS' },
  })
  void emitEvent({ event: 'payment_paid', aggregateType: 'payment', aggregateId: order.id, metadata: { method: 'RAZORPAY', status: 'SUCCESS' } })
  return ok({ paymentStatus: 'SUCCESS', idempotentReplay: false })
}

export const POST = withObservability({ name: 'payments.verify' }, handler)
