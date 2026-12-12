import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { refundPayment, PaymentNotConfigured, RazorpayError } from '@/lib/payments/razorpay'
import { creditWallet } from '@/lib/wallet'
import { formatINR } from '@/lib/money'
import { z } from 'zod'
import { parseBody, idSchema, longTextSchema, paiseSchema, scalarSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  idempotencyKey: scalarSchema.nullable().optional(),
  toWallet: scalarSchema.nullable().optional(),
  amountPaise: paiseSchema.nullable().optional(),
  reason: longTextSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/payments/refund
// Body: { orderId, amountPaise?, toWallet?, idempotencyKey (required), reason? }
//
// Admin or the fulfilling pharmacy (owner/member) may refund a captured
// payment, fully or partially, either back through Razorpay or as a
// wallet credit to the patient. COD payments can only refund to wallet
// (cash return is offline and must not be faked in the ledger).
// idempotencyKey is required so a retried request cannot double-refund.
async function handler(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'PHARMACY_ADMIN', 'PHARMACIST'])
  if (!session) return badRequest('Authentication required')

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const orderId = (body.orderId || '').toString()
  const idempotencyKey = (body.idempotencyKey || '').toString().trim()
  const toWallet = body.toWallet === true
  if (!orderId) return badRequest('orderId required')
  if (!idempotencyKey) return badRequest('idempotencyKey required')

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      payment: true,
      patient: { select: { userId: true } },
      pharmacy: { select: { userId: true } },
    },
  })
  if (!order || !order.payment) return notFound('Order not found')

  if (!['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    let own = session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!own) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      own = !!member
    }
    if (!own) return notFound('Order not found')
  }

  const payment = order.payment
  // Idempotent replay: a prior refund with this key already recorded.
  const priorAudits = await db.auditLog.findMany({
    where: { action: 'PAYMENT_REFUND', resourceType: 'Payment', resourceId: payment.id },
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  for (const audit of priorAudits) {
    try {
      const meta = JSON.parse(audit.metadata || '{}')
      if (meta.idempotencyKey === idempotencyKey) {
        return ok({ refund: meta, paymentStatus: payment.status, idempotentReplay: true })
      }
    } catch { /* ignore malformed metadata */ }
  }

  if (!['SUCCESS', 'PARTIAL_REFUND', 'REFUND_PENDING'].includes(payment.status)) {
    return badRequest(`Payment in status ${payment.status} cannot be refunded`)
  }

  const priorRefunds = await db.paymentTransaction.findMany({
    where: { paymentId: payment.id, type: 'REFUND', status: { in: ['SUCCESS', 'PENDING'] } },
    select: { amountPaise: true },
  })
  const alreadyRefunded = priorRefunds.reduce((s: bigint, r: any) => s + r.amountPaise, 0n)
  const remaining: bigint = BigInt(payment.amount) - alreadyRefunded
  if (remaining <= 0n) return badRequest('Payment already fully refunded')

  let amountPaise: bigint
  if (body.amountPaise != null) {
    if (!Number.isSafeInteger(body.amountPaise) || body.amountPaise <= 0) {
      return badRequest('Invalid amountPaise')
    }
    amountPaise = BigInt(body.amountPaise)
  } else {
    amountPaise = remaining
  }
  if (amountPaise > remaining) {
    return badRequest(`Refund exceeds remaining refundable amount ${formatINR(remaining)}`)
  }

  let refundRef: string
  let refundStatus: string
  let paymentStatus: string = payment.status

  if (toWallet) {
    if (!order.patient?.userId) return badRequest('Patient account not found for wallet credit')
    const result = await db.$transaction(async (tx: any) => {
      const credit = await creditWallet(
        {
          userId: order.patient!.userId,
          amountPaise,
          idempotencyKey: `refund:${idempotencyKey}`,
          type: 'REFUND',
          referenceType: 'PAYMENT',
          referenceId: payment.id,
          description: `Refund for order ${order.orderCode}`,
        },
        tx,
      )
      const ledger = await tx.paymentTransaction.create({
        data: {
          paymentId: payment.id,
          type: 'REFUND',
          amountPaise,
          status: 'SUCCESS',
          gatewayRef: `wallet:${credit.transaction.id}`,
        },
      })
      const newStatus = alreadyRefunded + amountPaise >= payment.amount ? 'REFUNDED' : 'PARTIAL_REFUND'
      await tx.payment.update({ where: { id: payment.id }, data: { status: newStatus } })
      return { ledger, newStatus }
    })
    refundRef = result.ledger.gatewayRef
    refundStatus = 'SUCCESS'
    paymentStatus = result.newStatus
  } else {
    if (payment.method === 'COD' || !payment.razorpayPaymentId) {
      return badRequest('Gateway refund unavailable for this payment; use toWallet')
    }
    let gatewayRefund
    try {
      gatewayRefund = await refundPayment({
        paymentId: payment.razorpayPaymentId,
        amountPaise,
      })
    } catch (e: any) {
      if (e instanceof PaymentNotConfigured) {
        return fail({ code: e.code, message: 'Online payments are not configured' }, 503)
      }
      if (e instanceof RazorpayError) return fail({ code: e.code, message: e.message }, 502)
      throw e
    }
    refundRef = gatewayRefund.id
    refundStatus =
      gatewayRefund.status === 'processed' ? 'SUCCESS'
      : gatewayRefund.status === 'failed' ? 'FAILED'
      : 'PENDING'
    const newStatus =
      refundStatus !== 'FAILED' && alreadyRefunded + amountPaise >= payment.amount
        ? 'REFUNDED'
        : refundStatus !== 'FAILED'
          ? 'PARTIAL_REFUND'
          : payment.status
    await db.$transaction(async (tx: any) => {
      const existing = await tx.paymentTransaction.findFirst({
        where: { paymentId: payment.id, type: 'REFUND', gatewayRef: refundRef },
      })
      if (!existing) {
        await tx.paymentTransaction.create({
          data: {
            paymentId: payment.id,
            type: 'REFUND',
            amountPaise,
            status: refundStatus,
            gatewayRef: refundRef,
          },
        })
      }
      if (newStatus !== payment.status) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: newStatus } })
      }
    })
    paymentStatus = newStatus
  }

  const refundMeta = {
    idempotencyKey,
    refundRef,
    amountPaise: Number(amountPaise),
    toWallet,
    status: refundStatus,
    reason: body.reason || null,
  }
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'PAYMENT_REFUND',
      resourceType: 'Payment',
      resourceId: payment.id,
      metadata: JSON.stringify(refundMeta),
    },
  })
  if (order.patient?.userId && refundStatus !== 'FAILED') {
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: 'PAYMENT_REFUNDED',
        title: 'Refund Initiated',
        message: `${formatINR(amountPaise)} refund for order ${order.orderCode} ${toWallet ? 'credited to your wallet' : 'is being processed to your original payment method'}.`,
        data: JSON.stringify({ orderId: order.id }),
      },
    }).catch(() => null)
  }

  return ok({ refund: refundMeta, paymentStatus, idempotentReplay: false })
}

export const POST = withObservability({ name: 'payments.refund' }, handler)
