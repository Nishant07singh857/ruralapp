import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { refundPayment, isRazorpayConfigured, PaymentNotConfigured, RazorpayError } from '@/lib/payments/razorpay'
import { creditWallet } from '@/lib/wallet'
import { formatINR } from '@/lib/money'
import { refundClaimKey } from '@/lib/order-security'
import { z } from 'zod'
import { parseBody, idSchema, longTextSchema, paiseSchema, scalarSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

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
// wallet credit to the patient. COD payments can only refund to wallet.
//
// Idempotency is ATOMIC (report §9.5): before any money moves, a claim
// PaymentTransaction row is created in a transaction that locks the
// Payment row (SELECT ... FOR UPDATE), recomputes the remaining
// refundable amount including PENDING claims, writes the audit row, and
// inserts the claim under the UNIQUE idempotencyKey
// refund:<paymentId>:<client key>. A concurrent duplicate collides /
// replays instead of double-refunding; a different key is serialised by
// the row lock so total refunds can never exceed the captured amount.
// If the gateway call fails ambiguously the claim stays PENDING (money
// may have moved) and the same key replays as pending for
// reconciliation via the refund webhook — it never blindly retries.
async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN', 'PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const orderId = (body.orderId || '').toString()
  const idempotencyKey = (body.idempotencyKey || '').toString().trim()
  const toWallet = body.toWallet === true
  if (!orderId) return badRequest('orderId required')
  if (!idempotencyKey) return badRequest('idempotencyKey required')
  if (body.amountPaise != null && (!Number.isSafeInteger(body.amountPaise) || body.amountPaise <= 0)) {
    return badRequest('Invalid amountPaise')
  }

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
  // Pre-claim validation so an unusable request never leaves a claim row.
  if (!toWallet && (payment.method === 'COD' || !payment.razorpayPaymentId)) {
    return badRequest('Gateway refund unavailable for this payment; use toWallet')
  }
  if (!toWallet && !isRazorpayConfigured()) {
    return fail({ code: 'PAYMENT_NOT_CONFIGURED', message: 'Online payments are not configured' }, 503)
  }
  if (toWallet && !order.patient?.userId) {
    return badRequest('Patient account not found for wallet credit')
  }

  const claimKey = refundClaimKey(payment.id, idempotencyKey)
  type ClaimResult =
    | { kind: 'claimed'; claimId: string; amountPaise: bigint; alreadyRefunded: bigint }
    | { kind: 'replay'; refund: any; paymentStatus: string }
    | { kind: 'error'; message: string; code?: string }

  let claim: ClaimResult
  try {
    claim = await db.$transaction(async (tx: any): Promise<ClaimResult> => {
      // Serialise all refund claims for this payment.
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${payment.id} FOR UPDATE`
      const fresh = await tx.payment.findUnique({ where: { id: payment.id } })
      if (!fresh) return { kind: 'error', message: 'Payment not found' }

      const existing = await tx.paymentTransaction.findUnique({
        where: { idempotencyKey: claimKey },
      })
      if (existing) {
        if (body.amountPaise != null && BigInt(body.amountPaise) !== existing.amountPaise) {
          return { kind: 'error', message: 'idempotencyKey already used with a different amount', code: 'IDEMPOTENCY_CONFLICT' }
        }
        return {
          kind: 'replay',
          refund: {
            idempotencyKey,
            refundRef: existing.gatewayRef,
            amountPaise: Number(existing.amountPaise),
            toWallet,
            status: existing.status,
            reason: body.reason || null,
          },
          paymentStatus: fresh.status,
        }
      }

      if (!['SUCCESS', 'PARTIAL_REFUND', 'REFUND_PENDING'].includes(fresh.status)) {
        return { kind: 'error', message: `Payment in status ${fresh.status} cannot be refunded` }
      }
      const priorRefunds = await tx.paymentTransaction.findMany({
        where: { paymentId: payment.id, type: 'REFUND', status: { in: ['SUCCESS', 'PENDING'] } },
        select: { amountPaise: true },
      })
      const alreadyRefunded = priorRefunds.reduce((s: bigint, r: any) => s + r.amountPaise, 0n)
      const remaining: bigint = BigInt(fresh.amount) - alreadyRefunded
      if (remaining <= 0n) return { kind: 'error', message: 'Payment already fully refunded' }
      const amountPaise: bigint = body.amountPaise != null ? BigInt(body.amountPaise) : remaining
      if (amountPaise > remaining) {
        return { kind: 'error', message: `Refund exceeds remaining refundable amount ${formatINR(remaining)}` }
      }

      // Audit BEFORE money moves, in the same transaction as the claim.
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'PAYMENT_REFUND_CLAIMED',
          resourceType: 'Payment',
          resourceId: payment.id,
          metadata: JSON.stringify({
            idempotencyKey, amountPaise: Number(amountPaise), toWallet,
            reason: body.reason || null,
          }),
        },
      })
      const created = await tx.paymentTransaction.create({
        data: {
          paymentId: payment.id,
          type: 'REFUND',
          amountPaise,
          status: 'PENDING',
          gatewayRef: `refund-claim:${idempotencyKey}`,
          idempotencyKey: claimKey,
        },
      })
      return { kind: 'claimed', claimId: created.id, amountPaise, alreadyRefunded }
    })
  } catch (e: any) {
    if (e?.code === 'P2002') {
      // Unique claim-key collision: the concurrent winner owns the refund.
      const existing = await (db as any).paymentTransaction.findUnique({
        where: { idempotencyKey: claimKey },
      }).catch(() => null)
      if (existing) {
        return ok({
          refund: {
            idempotencyKey, refundRef: existing.gatewayRef,
            amountPaise: Number(existing.amountPaise), toWallet,
            status: existing.status, reason: body.reason || null,
          },
          paymentStatus: payment.status,
          idempotentReplay: true,
        })
      }
    }
    throw e
  }

  if (claim.kind === 'error') return badRequest(claim.message, claim.code)
  if (claim.kind === 'replay') {
    return ok({ refund: claim.refund, paymentStatus: claim.paymentStatus, idempotentReplay: true })
  }

  const { claimId, amountPaise, alreadyRefunded } = claim
  let refundRef: string
  let refundStatus: string
  let paymentStatus: string = payment.status

  const settleClaim = async (status: string, gatewayRef: string) => {
    const newStatus =
      status === 'FAILED'
        ? payment.status
        : alreadyRefunded + amountPaise >= payment.amount
          ? 'REFUNDED'
          : 'PARTIAL_REFUND'
    await db.$transaction(async (tx: any) => {
      await tx.paymentTransaction.update({
        where: { id: claimId },
        data: { status, gatewayRef },
      })
      if (newStatus !== payment.status) {
        await tx.payment.update({ where: { id: payment.id }, data: { status: newStatus } })
      }
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'PAYMENT_REFUND',
          resourceType: 'Payment',
          resourceId: payment.id,
          metadata: JSON.stringify({
            idempotencyKey, refundRef: gatewayRef,
            amountPaise: Number(amountPaise), toWallet, status,
            reason: body.reason || null,
          }),
        },
      })
    })
    return newStatus
  }

  if (toWallet) {
    // Wallet credit + claim settlement in one transaction; the wallet
    // movement itself is idempotent under refund:<key>.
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
      const gatewayRef = `wallet:${credit.transaction.id}`
      const newStatus = alreadyRefunded + amountPaise >= payment.amount ? 'REFUNDED' : 'PARTIAL_REFUND'
      await tx.paymentTransaction.update({
        where: { id: claimId },
        data: { status: 'SUCCESS', gatewayRef },
      })
      await tx.payment.update({ where: { id: payment.id }, data: { status: newStatus } })
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'PAYMENT_REFUND',
          resourceType: 'Payment',
          resourceId: payment.id,
          metadata: JSON.stringify({
            idempotencyKey, refundRef: gatewayRef,
            amountPaise: Number(amountPaise), toWallet: true, status: 'SUCCESS',
            reason: body.reason || null,
          }),
        },
      })
      return { gatewayRef, newStatus }
    })
    refundRef = result.gatewayRef
    refundStatus = 'SUCCESS'
    paymentStatus = result.newStatus
  } else {
    let gatewayRefund
    try {
      gatewayRefund = await refundPayment({
        paymentId: payment.razorpayPaymentId!,
        amountPaise,
      })
    } catch (e: any) {
      // Ambiguous: money may have moved. Claim stays PENDING for
      // reconciliation; the same key replays as PENDING, never retries
      // the gateway blindly.
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'PAYMENT_REFUND_GATEWAY_ERROR',
          resourceType: 'Payment',
          resourceId: payment.id,
          metadata: JSON.stringify({
            idempotencyKey, amountPaise: Number(amountPaise),
            error: e?.code || 'GATEWAY_ERROR',
          }),
        },
      }).catch(() => undefined)
      if (e instanceof PaymentNotConfigured) {
        return fail({ code: e.code, message: 'Online payments are not configured; refund claim recorded as pending' }, 503)
      }
      if (e instanceof RazorpayError) {
        log.error({ msg: '[payments.refund] gateway failed:', err: e })
        return fail({ code: e.code, message: 'Payment gateway error. Please try again.' }, 502)
      }
      throw e
    }
    refundRef = gatewayRefund.id
    refundStatus =
      gatewayRefund.status === 'processed' ? 'SUCCESS'
      : gatewayRefund.status === 'failed' ? 'FAILED'
      : 'PENDING'
    paymentStatus = await settleClaim(refundStatus, refundRef)
  }

  const refundMeta = {
    idempotencyKey,
    refundRef,
    amountPaise: Number(amountPaise),
    toWallet,
    status: refundStatus,
    reason: body.reason || null,
  }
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
