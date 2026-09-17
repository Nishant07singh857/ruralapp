import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

// State machine — BOOKED → SAMPLE_COLLECTED → PROCESSING → REPORT_READY → DELIVERED
const ALLOWED: Record<string, string[]> = {
  BOOKED: ['SAMPLE_COLLECTED', 'CANCELLED'],
  SAMPLE_COLLECTED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['REPORT_READY'],
  REPORT_READY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
}

const STATUS_TITLES: Record<string, string> = {
  BOOKED: 'Lab Test Booked',
  SAMPLE_COLLECTED: 'Sample Collected',
  PROCESSING: 'Sample Processing',
  REPORT_READY: 'Report Ready',
  DELIVERED: 'Report Delivered',
  CANCELLED: 'Lab Order Cancelled',
}

// POST /api/v1/lab-orders/[id]/status
// Body: { status, reportUrl?, notes? }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'LAB_OPERATOR'])
  if (!session) return badRequest('Admin or lab operator access required')

  const body = await req.json().catch(() => ({} as any))
  const nextStatus = body.status
  if (!nextStatus) return badRequest('status required')

  const order = await db.labOrder.findUnique({
    where: { id },
    include: { lab: true, test: true, patient: { include: { user: true } } },
  })
  if (!order) return notFound('Lab order not found')

  const allowed = ALLOWED[order.status] || []
  if (!allowed.includes(nextStatus)) {
    return badRequest(`Cannot transition from ${order.status} to ${nextStatus}`)
  }

  const updateData: any = { status: nextStatus }
  // Report URL can be set when entering REPORT_READY
  if (nextStatus === 'REPORT_READY' && body.reportUrl) {
    updateData.reportUrl = body.reportUrl
  }
  if (nextStatus === 'DELIVERED' && order.paymentStatus === 'PENDING') {
    updateData.paymentStatus = 'PAID'
  }

  const updated = await db.labOrder.update({
    where: { id },
    data: updateData,
    include: {
      lab: true,
      test: true,
      patient: { include: { user: true } },
    },
  })

  // Notify patient
  if (order.patient?.user) {
    await db.notification.create({
      data: {
        userId: order.patient.userId,
        type: `LAB_${nextStatus}`,
        title: STATUS_TITLES[nextStatus] || `Lab ${nextStatus}`,
        message: `Your ${order.test.name} test (order ${order.orderCode}) is now ${nextStatus.replace(/_/g, ' ').toLowerCase()}.`,
        data: JSON.stringify({ orderId: id, status: nextStatus, reportUrl: updateData.reportUrl || null }),
      },
    })
    await relay({
      channel: channels.user(order.patient.userId),
      event: events.NOTIFICATION,
      payload: {
        type: `LAB_${nextStatus}`,
        title: STATUS_TITLES[nextStatus] || `Lab ${nextStatus}`,
        message: `${order.test.name} — ${nextStatus.replace(/_/g, ' ').toLowerCase()}`,
        orderId: id,
      },
    })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: `LAB_${nextStatus}`,
      resourceType: 'LabOrder',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, from: order.status, to: nextStatus }),
    },
  })

  return ok({ order: updated })
}
