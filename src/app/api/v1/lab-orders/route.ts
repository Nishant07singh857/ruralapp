import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole, notFound } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID } from 'crypto'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/lab-orders — patient's lab orders
export async function GET(req: NextRequest) {
  try {
    const session = await requireRole(req, ['PATIENT', 'ADMIN'])
    if (!session) return badRequest('Authentication required')

    const where: any = {}
    if (session.role === ROLES.PATIENT && session.patientId) where.patientId = session.patientId

    const orders = await db.labOrder.findMany({
      where,
      include: {
        lab: true,
        test: true,
        patient: { include: { user: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
    return ok({ items: orders, total: orders.length })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// POST /api/v1/lab-orders — book a lab test (patient only)
// Body: { testId, scheduledAt, homeCollection?, address?, pincode?, idempotencyKey? }
// If idempotencyKey matches an existing LabOrder, that order is returned (no double-create).
async function bookLabHandler(req: NextRequest) {
  try {
    const session = await requireRole(req, ['PATIENT', 'ADMIN'])
    if (!session || !session.patientId) return badRequest('Patient authentication required')

    const body = await req.json().catch(() => ({} as any))
    const { testId } = body
    if (!testId) return badRequest('testId required')
    if (!body.scheduledAt) return badRequest('scheduledAt required')

    // ---------- IDEMPOTENCY ----------
    let idempotencyKey: string | undefined =
      (body.idempotencyKey || '').toString().trim() || undefined
    if (idempotencyKey) {
      const existing = await db.labOrder.findUnique({
        where: { idempotencyKey },
        include: { lab: true, test: true, patient: { include: { user: true } } },
      })
      if (existing) return ok({ order: existing, idempotentReplay: true })
    } else {
      idempotencyKey = randomUUID()
    }

    const test = await db.labTest.findUnique({
      where: { id: testId },
      include: { lab: true },
    })
    if (!test || !test.active) return notFound('Lab test not found')
    if (test.lab.verificationStatus !== 'APPROVED') return badRequest('Lab not approved')

    const scheduledAt = new Date(body.scheduledAt)
    if (Number.isNaN(scheduledAt.getTime())) return badRequest('Invalid scheduledAt')

    const homeCollection = body.homeCollection !== false
    const address = (body.address || '').toString().trim() || null
    const pincode = (body.pincode || '').toString().trim() || null

    if (homeCollection && !address) return badRequest('Address required for home collection')

    const orderCode = `LAB-${Math.floor(100000 + Math.random() * 899999)}`
    const order = await db.labOrder.create({
      data: {
        orderCode,
        idempotencyKey,
        patientId: session.patientId,
        labId: test.labId,
        testId,
        status: 'BOOKED',
        scheduledAt,
        homeCollection,
        address,
        pincode,
        price: test.price,
        paymentStatus: 'PENDING',
      },
      include: {
        lab: true,
        test: true,
        patient: { include: { user: true } },
      },
    })

    // Notify lab owner if there is one (labs may not have a userId; we still record audit)
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'LAB_ORDER_BOOKED',
        resourceType: 'LabOrder',
        resourceId: order.id,
        metadata: JSON.stringify({ orderCode, testId, labId: test.labId, price: test.price, idempotencyKey }),
      },
    })

    // Realtime relay — let patient subscribers (e.g. lab-orders list) refresh
    await relay({
      channel: channels.user(session.userId),
      event: events.NOTIFICATION,
      payload: {
        type: 'LAB_ORDER_BOOKED',
        title: 'Lab Test Booked',
        message: `Your ${test.name} test is booked. Order ${orderCode}.`,
        orderId: order.id,
      },
    })

    return ok({ order, idempotencyKey })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability({ name: 'lab-orders.create' }, bookLabHandler)
