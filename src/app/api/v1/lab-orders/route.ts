import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID, randomInt } from 'crypto'
import { licenceBlockReason } from '@/lib/licence'
import { accreditationBookingBlockReason } from '@/lib/lab-qa'
import { LAB_ORDER_STATUSES, isLabStaffRole } from '@/lib/lab'
import {
  labOrderDto,
  labOrderInclude,
  labProfileDto,
  resolvePatientId,
  resolveStaffLab,
} from '@/lib/lab-server'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema, pincodeSchema, queryIntSchema, scalarSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const bookLabHandlerBodySchema = z.object({
  scheduledAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
  idempotencyKey: scalarSchema.nullable().optional(),
  homeCollection: z.boolean().nullable().optional(),
  address: z.string().max(10000).nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  testId: z.union([z.literal(''), idSchema]).nullable().optional(),
})

const getQuerySchema = z.object({
  status: z.enum(LAB_ORDER_STATUSES).optional(),
  limit: queryIntSchema(1, 200).optional(),
  offset: queryIntSchema(0, 100_000).optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/lab-orders — scoped queue/list.
//  PATIENT: own orders. LAB_ADMIN/LAB_OPERATOR: own lab's queue (+ lab
//  profile with licence gate state). ADMIN/SUPER_ADMIN: all.
// Query: ?status=BOOKED|...&limit=&offset=
// Response: { items, total, summary: { byStatus, todayBookings,
//             todayBookingsValuePaise }, lab? } — report references are
// never exposed; items carry hasReport/reportAvailable instead.
async function GETHandler(req: NextRequest) {
  try {
    const parsedQuery = parseQuery(req, getQuerySchema)
    if (!parsedQuery.ok) return parsedQuery.response
    const { status, limit = 100, offset = 0 } = parsedQuery.data

    const gate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN', 'LAB_ADMIN', 'LAB_OPERATOR'])
    if (!gate.session) return gate.response
    const session = gate.session

    // Fail closed: missing profile => 403, never the full table.
    const scope: Record<string, string> = {}
    let viewer: 'patient' | 'lab' | 'admin' = 'admin'
    let lab: Awaited<ReturnType<typeof resolveStaffLab>> = null
    if (session.role === 'PATIENT') {
      viewer = 'patient'
      const patientId = await resolvePatientId(session)
      if (!patientId) return forbidden('Patient profile not found')
      scope.patientId = patientId
    } else if (isLabStaffRole(session.role)) {
      viewer = 'lab'
      lab = await resolveStaffLab(session)
      if (!lab) return forbidden('Lab profile not found')
      scope.labId = lab.id
    }

    const where = status ? { ...scope, status } : scope
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    const [orders, total, grouped, today] = await Promise.all([
      db.labOrder.findMany({
        where,
        include: labOrderInclude,
        orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'desc' }],
        take: limit,
        skip: offset,
      }),
      db.labOrder.count({ where }),
      db.labOrder.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
      db.labOrder.aggregate({
        where: { ...scope, createdAt: { gte: startOfToday }, status: { not: 'CANCELLED' } },
        _count: { _all: true },
        _sum: { price: true },
      }),
    ])

    const byStatus: Record<string, number> = Object.fromEntries(
      LAB_ORDER_STATUSES.map((s) => [s, 0]),
    )
    for (const g of grouped) byStatus[g.status] = g._count._all

    return ok({
      items: orders.map((o) => labOrderDto(o as never, viewer)),
      total,
      summary: {
        byStatus,
        todayBookings: today._count._all,
        // Booked value (paise), NOT collected revenue — paymentStatus is
        // tracked separately and lab payments are not captured online yet.
        todayBookingsValuePaise: Number(today._sum.price ?? 0),
      },
      ...(lab ? { lab: labProfileDto(lab as never) } : {}),
    })
  } catch (error) {
    log.error({ msg: 'lab-orders error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// POST /api/v1/lab-orders — book a lab test (patient only)
// Body: { testId, scheduledAt, homeCollection?, address?, pincode?, idempotencyKey? }
async function bookLabHandler(req: NextRequest) {
  try {
    const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
    if (!gate.session) return gate.response
    const session = gate.session
    const patientId = await resolvePatientId(session)
    if (!patientId) return forbidden('Patient profile not found')

    const parsedBody = await parseBody(req, bookLabHandlerBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data
    if (!body.testId) return badRequest('testId required')
    if (!body.scheduledAt) return badRequest('scheduledAt required')

    let idempotencyKey: string | undefined =
      (body.idempotencyKey || '').toString().trim() || undefined
    if (idempotencyKey) {
      const existing = await db.labOrder.findUnique({
        where: { idempotencyKey },
        include: labOrderInclude,
      })
      if (existing && existing.patientId !== patientId) {
        return forbidden('Idempotency key belongs to another patient')
      }
      if (existing) {
        return ok({ order: labOrderDto(existing as never, 'patient'), idempotentReplay: true })
      }
    } else {
      idempotencyKey = randomUUID()
    }

    const test = await db.labTest.findUnique({
      where: { id: body.testId },
      include: { lab: true },
    })
    if (!test || !test.active) return notFound('Lab test not found')
    // Unverified or licence-expired labs receive no lab orders.
    const labBlock = licenceBlockReason(test.lab, 'Lab')
    if (labBlock) return badRequest(labBlock)
    const nablBlock = accreditationBookingBlockReason(test.lab as any)
    if (nablBlock) return badRequest(nablBlock)

    const scheduledAt = new Date(body.scheduledAt)
    if (Number.isNaN(scheduledAt.getTime())) return badRequest('Invalid scheduledAt')
    if (scheduledAt.getTime() < Date.now() - 24 * 60 * 60 * 1000) {
      return badRequest('scheduledAt cannot be in the past')
    }

    const homeCollection = body.homeCollection !== false
    const address = (body.address || '').toString().trim() || null
    const pincode = (body.pincode || '').toString().trim() || null
    if (homeCollection && !address) return badRequest('Address required for home collection')
    if (homeCollection && !test.lab.homeCollection) {
      return badRequest('This lab does not offer home collection')
    }

    const orderCode = `LAB-${randomInt(100000, 1000000)}`
    const order = await db.labOrder.create({
      data: {
        orderCode,
        idempotencyKey,
        patientId,
        labId: test.labId,
        testId: body.testId,
        status: 'BOOKED',
        scheduledAt,
        homeCollection,
        address,
        pincode,
        price: test.price, // paise
        paymentStatus: 'PENDING',
      },
      include: labOrderInclude,
    })

    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'LAB_ORDER_BOOKED',
        resourceType: 'LabOrder',
        resourceId: order.id,
        metadata: JSON.stringify({ orderCode, testId: body.testId, labId: test.labId, pricePaise: Number(test.price), idempotencyKey }),
      },
    })

    // Notify the lab owner (in-app + realtime) so the queue is acted on.
    if (test.lab.userId) {
      await db.notification.create({
        data: {
          userId: test.lab.userId,
          type: 'LAB_ORDER_BOOKED',
          title: 'New Lab Order',
          message: `${test.name} booked (${orderCode}) for ${scheduledAt.toLocaleString('en-IN')}.`,
          data: JSON.stringify({ orderId: order.id, status: 'BOOKED' }),
        },
      }).catch(() => {})
      await relay({
        channel: channels.user(test.lab.userId),
        event: events.NOTIFICATION,
        payload: { type: 'LAB_ORDER_BOOKED', title: 'New Lab Order', message: `${test.name} — ${orderCode}`, orderId: order.id },
      }).catch(() => {})
    }
    await relay({
      channel: channels.user(session.userId),
      event: events.NOTIFICATION,
      payload: {
        type: 'LAB_ORDER_BOOKED',
        title: 'Lab Test Booked',
        message: `Your ${test.name} test is booked. Order ${orderCode}.`,
        orderId: order.id,
      },
    }).catch(() => {})

    return ok({ order: labOrderDto(order as never, 'patient'), idempotencyKey })
  } catch (error) {
    log.error({ msg: 'lab-orders error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

export const POST = withObservability({ name: 'lab-orders.create' }, bookLabHandler)

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
