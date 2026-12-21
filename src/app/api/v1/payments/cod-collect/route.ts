import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { formatINR } from '@/lib/money'
import { z } from 'zod'
import { parseBody, idSchema, paiseSchema } from '@/lib/validation'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const handlerBodySchema = z.object({
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
  collectedPaise: paiseSchema.nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/payments/cod-collect
// Body: { orderId, collectedPaise }
// Records cash collection for a COD order by the assigned delivery
// partner, the fulfilling pharmacy (pickup / late reconciliation) or an
// admin. Reconciled against the DB order total: exact amount marks the
// payment SUCCESS; any mismatch writes a MISMATCH ledger row + audit and
// leaves the payment PENDING (never faked as paid).
async function handler(req: NextRequest) {
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const orderId = (body.orderId || '').toString()
  if (!orderId) return badRequest('orderId required')
  if (!Number.isSafeInteger(body.collectedPaise) || body.collectedPaise < 0) {
    return badRequest('collectedPaise (integer paise) required')
  }
  const collectedPaise = BigInt(body.collectedPaise)

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      payment: true,
      pharmacy: { select: { userId: true } },
      delivery: { select: { partnerId: true } },
    },
  })
  if (!order || !order.payment) return notFound('Order not found')

  let allowed = ['ADMIN', 'SUPER_ADMIN'].includes(session.role)
  if (!allowed && session.role === 'DELIVERY_PARTNER') {
    allowed = order.delivery?.partnerId === session.userId
  }
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    allowed = session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!allowed) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      allowed = !!member
    }
  }
  if (!allowed) return notFound('Order not found')

  if (order.payment.method !== 'COD') return badRequest('Order is not cash on delivery')
  if (order.payment.status === 'SUCCESS') return badRequest('COD already collected')
  if (order.payment.status !== 'PENDING') {
    return badRequest(`Payment is ${order.payment.status}`)
  }
  // Cash is collected at handover only: after DELIVERED, or at the
  // counter for a READY_FOR_PICKUP pickup order. Never while merely
  // out for delivery (that would mark cash collected before handover).
  const atHandover =
    order.status === 'DELIVERED' ||
    (order.status === 'READY_FOR_PICKUP' && order.fulfilmentType === 'PICKUP')
  if (!atHandover) {
    return badRequest(`Order is ${order.status}; COD is collected at handover`)
  }

  const expected = order.payment.amount
  const mismatch = collectedPaise !== expected

  let claimWon = true
  await db.$transaction(async (tx: any) => {
    if (!mismatch) {
      const claimed = await tx.payment.updateMany({
        where: { id: order.payment!.id, status: 'PENDING' },
        data: { status: 'SUCCESS', transactionId: `COD-${order.orderCode}` },
      })
      claimWon = claimed.count === 1
      if (!claimWon) return
    }
    await tx.paymentTransaction.create({
      data: {
        paymentId: order.payment!.id,
        type: 'COD_COLLECTION',
        amountPaise: collectedPaise,
        status: mismatch ? 'MISMATCH' : 'SUCCESS',
        gatewayRef: `COD-${order.orderCode}`,
      },
    })
    if (mismatch) {
      await tx.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'COD_MISMATCH',
          resourceType: 'Order',
          resourceId: order.id,
          metadata: JSON.stringify({
            orderCode: order.orderCode,
            expectedPaise: Number(expected),
            collectedPaise: Number(collectedPaise),
          }),
        },
      })
    }
  })

  if (!claimWon) return badRequest('COD already collected')
  return ok({
    paymentStatus: mismatch ? 'PENDING' : 'SUCCESS',
    mismatch,
    expectedPaise: Number(expected),
    collectedPaise: Number(collectedPaise),
    message: mismatch
      ? `Collected ${formatINR(collectedPaise)} does not match order total ${formatINR(expected)}; flagged for reconciliation`
      : 'COD collected and reconciled',
  })
}

export const POST = withObservability({ name: 'payments.codCollect' }, handler)
