import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  PaymentNotConfigured,
  RazorpayError,
} from '@/lib/payments/razorpay'
import { z } from 'zod'
import { parseBody, idSchema, scalarSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  forceNew: scalarSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/payments/create-order  Body: { orderId, forceNew? }
// Creates (or returns the existing pending) Razorpay order for the
// patient's own order. Amount always comes from the DB order total
// (paise) — client amounts are ignored. Returns the public key id for
// Razorpay Checkout; the secret never leaves the server.
// Fail closed: 503 when Razorpay env keys are not configured.
async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!isRazorpayConfigured()) {
    return fail(
      { code: 'PAYMENT_NOT_CONFIGURED', message: 'Online payments are not configured' },
      503,
    )
  }

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const orderId = (body.orderId || '').toString()
  if (!orderId) return badRequest('orderId required')

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { payment: true, patient: { select: { userId: true } } },
  })
  if (!order) return notFound('Order not found')
  if (session.role === 'PATIENT' && order.patient?.userId !== session.userId) {
    return notFound('Order not found')
  }
  if (['CANCELLED', 'REJECTED', 'FAILED', 'EXPIRED'].includes(order.status)) {
    return badRequest(`Order is ${order.status}`)
  }
  if (order.gateStatus === 'PENDING' || order.gateStatus === 'REJECTED') {
    return badRequest(
      'Pharmacist approval is pending for this order; payment opens after approval',
      'GATE_PENDING',
    )
  }
  if (!order.payment) return badRequest('No payment record for this order')
  if (order.payment.method === 'COD') return badRequest('Order is cash on delivery')
  if (order.payment.status === 'SUCCESS') return badRequest('Order already paid')
  if (['REFUNDED', 'PARTIAL_REFUND', 'REFUND_PENDING'].includes(order.payment.status)) {
    return badRequest(`Payment is ${order.payment.status}`)
  }

  const amountPaise = order.totalAmount
  if (amountPaise <= 0n) return badRequest('Order total is zero')

  // Reuse the pending Razorpay order on retry instead of minting a new one.
  if (order.payment.razorpayOrderId && order.payment.status === 'PENDING' && !body.forceNew) {
    return ok({
      razorpayOrderId: order.payment.razorpayOrderId,
      amountPaise: Number(amountPaise),
      currency: order.payment.currency || 'INR',
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: order.id,
      paymentId: order.payment.id,
      reused: true,
    })
  }

  let gatewayOrder
  try {
    gatewayOrder = await createRazorpayOrder({
      amountPaise,
      receipt: order.orderCode,
      notes: { orderId: order.id, orderCode: order.orderCode },
    })
  } catch (e: any) {
    if (e instanceof PaymentNotConfigured) {
      return fail({ code: e.code, message: 'Online payments are not configured' }, 503)
    }
    if (e instanceof RazorpayError) {
      // Provider description stays server-side; client gets a generic 502.
      log.error({ msg: '[payments.create-order] gateway failed:', err: e })
      return fail({ code: e.code, message: 'Payment gateway error. Please try again.' }, 502)
    }
    throw e
  }

  await db.$transaction(async (tx: any) => {
    await tx.payment.update({
      where: { id: order.payment!.id },
      data: {
        amount: amountPaise,
        status: 'PENDING',
        currency: gatewayOrder.currency,
        razorpayOrderId: gatewayOrder.id,
        razorpayPaymentId: null,
        razorpaySignature: null,
      },
    })
    await tx.paymentTransaction.create({
      data: {
        paymentId: order.payment!.id,
        type: 'ORDER_CREATED',
        amountPaise,
        status: 'PENDING',
        gatewayRef: gatewayOrder.id,
      },
    })
  })

  return ok({
    razorpayOrderId: gatewayOrder.id,
    amountPaise: Number(gatewayOrder.amountPaise),
    currency: gatewayOrder.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
    orderId: order.id,
    paymentId: order.payment.id,
    reused: false,
  })
}

export const POST = withObservability({ name: 'payments.createOrder' }, handler)
