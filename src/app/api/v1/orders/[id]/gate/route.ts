import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { pharmacyPublicSelect } from '@/lib/licence'
import { releaseStock } from '@/lib/stock'
import { evaluateGateApproval } from '@/lib/schedule-gate'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema, scalarSchema } from '@/lib/validation'

const gateHandlerBodySchema = z.object({
  action: scalarSchema.nullable().optional(),
  reason: longTextSchema.nullable().optional(),
  rejectPrescription: scalarSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const gateHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// PATCH /api/v1/orders/[id]/gate
// Body: { action: 'APPROVE' | 'REJECT', reason? }
//
// Schedule H/H1 pharmacist gate. Only a pharmacist (PHARMACIST or
// PHARMACY_ADMIN) belonging to the fulfilling pharmacy (owner or
// PharmacyMember) may decide — admins and other pharmacies cannot.
// APPROVE: gateStatus=APPROVED, approvedByPharmacistId/approvedAt set; an
//   attached prescription is marked VERIFIED by this pharmacist; a
//   dispensing-register AuditLog entry records medicine/batch/prescription
//   references (Schedule H1 register requirement).
// REJECT: gateStatus=REJECTED, order REJECTED, stock reservation released,
//   captured payment flagged REFUND_PENDING (refund via /payments/refund).
async function gateHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, gateHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const session = await requireRole(req, ['PHARMACIST', 'PHARMACY_ADMIN'])
  if (!session) return forbidden('Pharmacist access required')

  const parsedBody = await parseBody(req, gateHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const action = (body.action || '').toString().toUpperCase()
  if (!['APPROVE', 'REJECT'].includes(action)) return badRequest("action must be 'APPROVE' or 'REJECT'")
  const reason = (body.reason || '').toString().trim() || null
  if (action === 'REJECT' && !reason) return badRequest('reason is required to reject')

  const order = await db.order.findUnique({
    where: { id },
    include: { items: { include: { medicine: true } }, pharmacy: true, payment: true, patient: true },
  })
  if (!order) return notFound('Order not found')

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

  if (order.gateStatus !== 'PENDING') {
    return badRequest(`Gate is not pending (gateStatus=${order.gateStatus})`)
  }
  if (['CANCELLED', 'REJECTED', 'DELIVERED'].includes(order.status)) {
    return badRequest(`Order is ${order.status}`)
  }

  // P0 guard: APPROVE verifies the attached prescription, so Schedule
  // H/H1 items with no prescription attached (or a rejected one) can
  // never be approved. Server-side, before any write.
  if (action === 'APPROVE') {
    const prescription = order.prescriptionId
      ? await db.prescription.findUnique({
          where: { id: order.prescriptionId },
          select: { verificationStatus: true, status: true },
        })
      : null
    const approval = evaluateGateApproval(order.items, prescription)
    if (!approval.ok) return badRequest(approval.reason || 'Gate approval blocked', approval.code)
  }

  const reservations = await db.stockReservation.findMany({
    where: { orderId: id, status: 'ACTIVE' },
    include: { pharmacyStock: { include: { medicineBatch: true } } },
  })
  const batchRefs = reservations.map((r: any) => ({
    pharmacyStockId: r.pharmacyStockId,
    batchNumber: r.pharmacyStock?.medicineBatch?.batchNumber || null,
    expiryDate: r.pharmacyStock?.medicineBatch?.expiryDate || null,
    quantity: r.quantity,
  }))

  await db.$transaction(async (tx: any) => {
    // Claim the gate decision atomically so two pharmacists cannot race.
    const claimed = await tx.order.updateMany({
      where: { id, gateStatus: 'PENDING' },
      data:
        action === 'APPROVE'
          ? { gateStatus: 'APPROVED', approvedByPharmacistId: session.userId, approvedAt: new Date() }
          : { gateStatus: 'REJECTED', status: 'REJECTED' },
    })
    if (claimed.count !== 1) throw new Error('GATE_ALREADY_DECIDED')

    if (action === 'APPROVE' && order.prescriptionId) {
      await tx.prescription.update({
        where: { id: order.prescriptionId },
        data: {
          verificationStatus: 'VERIFIED',
          verifiedByPharmacistId: session.userId,
          verifiedAt: new Date(),
          status: 'VERIFIED',
          rejectionReason: null,
        },
      })
    }
    if (action === 'REJECT') {
      if (order.prescriptionId && body.rejectPrescription === true) {
        await tx.prescription.update({
          where: { id: order.prescriptionId },
          data: {
            verificationStatus: 'REJECTED',
            verifiedByPharmacistId: session.userId,
            rejectionReason: reason,
            status: 'REJECTED',
          },
        })
      }
      await releaseStock(tx, { orderId: id, actorId: session.userId })
      await tx.orderStatusHistory.create({
        data: { orderId: id, status: 'REJECTED', notes: reason, actorId: session.userId },
      })
      if (order.payment?.status === 'SUCCESS') {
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
    }

    // Dispensing register (Schedule H/H1): who approved what, which batch,
    // against which prescription.
    await tx.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: action === 'APPROVE' ? 'DISPENSING_REGISTER' : 'GATE_REJECTED',
        resourceType: 'Order',
        resourceId: id,
        metadata: JSON.stringify({
          orderCode: order.orderCode,
          pharmacyId: order.pharmacyId,
          prescriptionId: order.prescriptionId,
          reason,
          items: order.items.map((i: any) => ({
            medicineId: i.medicineId,
            medicineName: i.medicineName,
            schedule: i.medicine?.schedule || null,
            quantity: i.quantity,
          })),
          batches: batchRefs,
        }),
      },
    })
  }).catch((e: any) => {
    if (e?.message === 'GATE_ALREADY_DECIDED') throw Object.assign(new Error('Gate already decided'), { status: 400 })
    throw e
  })

  if (order.patient?.userId) {
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: action === 'APPROVE' ? 'ORDER_GATE_APPROVED' : 'ORDER_GATE_REJECTED',
        title: action === 'APPROVE' ? 'Prescription Verified' : 'Order Rejected by Pharmacist',
        message:
          action === 'APPROVE'
            ? `Pharmacist approved order ${order.orderCode}. It can now be prepared.`
            : `Order ${order.orderCode} was rejected: ${reason}`,
        data: JSON.stringify({ orderId: id }),
      },
    })
  }
  await relay({
    channel: channels.order(id),
    event: events.ORDER_STATUS,
    payload: { orderId: id, gateStatus: action === 'APPROVE' ? 'APPROVED' : 'REJECTED' },
  })

  const updated = await db.order.findUnique({
    where: { id },
    include: {
      items: true,
      pharmacy: { select: pharmacyPublicSelect },
      payment: { select: { id: true, amount: true, method: true, status: true, currency: true } },
    },
  })
  return ok({ order: updated })
}

export const PATCH = withObservability({ name: 'orders.gate' }, gateHandler)
