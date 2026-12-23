import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, fail, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { canReassign } from '@/lib/delivery-state'
import { rankPartnersForPickup, SchemaPendingError, dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, booleanSchema, shortTextSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

const handlerBodySchema = z.object({
  partnerId: z.union([z.literal(''), idSchema]).nullable().optional(),
  // auto=true: pick the best eligible partner via
  // src/lib/delivery-assignment.ts (nearest available, load cap,
  // stale-location exclusion, rating tiebreak).
  auto: booleanSchema.optional(),
  reason: shortTextSchema.nullable().optional(),
})

const handlerParamsSchema = z.object({
  id: idSchema,
})

export const runtime = 'nodejs'

// POST /api/v1/delivery/orders/[id]/assign
// Body: { partnerId } (manual) or { auto: true } (algorithmic).
// Admin or the fulfilling pharmacy (owner/member) assigns/reassigns a
// real DELIVERY_PARTNER user. Reassignment resets delivery status to
// ASSIGNED; after pickup only an admin with a reason may reassign
// (see canReassign). Auto-assign fails closed (409 NO_PARTNER_AVAILABLE)
// when nobody is eligible — it never invents a partner.
async function handler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, handlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN', 'PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, handlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(session.role)

  const order = await db.order.findUnique({
    where: { id },
    include: {
      pharmacy: { select: { userId: true, latitude: true, longitude: true } },
      delivery: { select: { id: true, status: true, partnerId: true } },
    },
  })
  if (!order) return notFound('Order not found')
  if (!order.delivery) return badRequest('Order has no delivery record')
  if (['DELIVERED', 'CANCELLED', 'REJECTED'].includes(order.status)) {
    return badRequest(`Order is ${order.status}`)
  }

  if (!isAdmin) {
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

  // Reassignment guard applies whenever a different partner takes over
  // (or the same partner is re-asserted after pickup).
  const isReassign = !!order.delivery.partnerId
  if (isReassign) {
    const guard = canReassign(order.delivery.status, { isAdmin, reason: body.reason })
    if (!guard.ok) return badRequest(guard.message || 'Cannot reassign', guard.code)
  }

  let partnerId = (body.partnerId || '').toString()
  let assignmentMeta: Record<string, unknown> = { mode: 'MANUAL' }
  let etaMinutes: number | null = null

  if (!partnerId && body.auto) {
    let result
    try {
      result = await rankPartnersForPickup({
        latitude: order.pharmacy?.latitude,
        longitude: order.pharmacy?.longitude,
      })
    } catch (err) {
      if (err instanceof SchemaPendingError) {
        return fail({ code: err.code, message: 'Auto-assignment needs partner profiles; assign manually for now' }, 503)
      }
      throw err
    }
    if (!result.chosen) {
      return fail(
        {
          code: 'NO_PARTNER_AVAILABLE',
          message: 'No eligible delivery partner right now (available, fresh location, under load cap, in radius)',
          details: { excluded: result.excluded },
        },
        409,
      )
    }
    partnerId = result.chosen.partnerId
    etaMinutes = result.chosen.etaMinutes
    assignmentMeta = {
      mode: 'AUTO',
      distanceKm: result.chosen.distanceKm,
      activeDeliveries: result.chosen.activeDeliveries,
      rating: result.chosen.rating,
      score: result.chosen.score,
      etaMinutes,
    }
  }
  if (!partnerId) return badRequest('partnerId required (or auto: true)')

  const partner = await db.user.findUnique({
    where: { id: partnerId },
    select: { id: true, name: true, phone: true, role: true, active: true },
  })
  if (!partner || partner.role !== 'DELIVERY_PARTNER' || !partner.active) {
    return badRequest('partnerId must be an active delivery partner')
  }

  const previousPartnerId = order.delivery.partnerId
  const delivery = await db.delivery.update({
    where: { orderId: id },
    data: {
      partnerId: partner.id,
      partnerName: partner.name,
      partnerPhone: partner.phone,
      status: 'ASSIGNED',
      ...(etaMinutes != null ? { etaMinutes } : {}),
    },
    select: {
      id: true, orderId: true, partnerId: true, partnerName: true,
      partnerPhone: true, status: true, etaMinutes: true, createdAt: true, updatedAt: true,
    },
  })
  // assignedAt snapshot (schema-pending column; best effort).
  await dbx.delivery
    .update({ where: { orderId: id }, data: { assignedAt: new Date() } })
    .catch((err: unknown) => {
      if (!isSchemaPendingError(err)) log.error({ msg: '[delivery.assign] assignedAt failed:', err: err })
    })

  await db.notification.create({
    data: {
      userId: partner.id,
      type: 'DELIVERY_ASSIGNED',
      title: 'New Delivery Assigned',
      message: `Order ${order.orderCode} has been assigned to you.`,
      data: JSON.stringify({ orderId: id, orderCode: order.orderCode }),
    },
  })
  if (previousPartnerId && previousPartnerId !== partner.id) {
    await db.notification.create({
      data: {
        userId: previousPartnerId,
        type: 'DELIVERY_REASSIGNED',
        title: 'Delivery Reassigned',
        message: `Order ${order.orderCode} has been reassigned to another partner.`,
        data: JSON.stringify({ orderId: id, orderCode: order.orderCode }),
      },
    }).catch(() => undefined)
  }
  await relay({
    channel: channels.user(partner.id),
    event: events.NOTIFICATION,
    payload: { type: 'DELIVERY_ASSIGNED', orderId: id, orderCode: order.orderCode },
  })
  await relay({
    channel: channels.order(id),
    event: events.DELIVERY_UPDATE,
    payload: { orderId: id, deliveryStatus: 'ASSIGNED', partnerName: partner.name },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: isReassign ? 'DELIVERY_REASSIGNED' : 'DELIVERY_ASSIGNED',
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({
        orderCode: order.orderCode,
        partnerId: partner.id,
        previousPartnerId,
        reason: body.reason || null,
        ...assignmentMeta,
      }),
    },
  })

  return ok({ delivery, assignment: assignmentMeta })
}

export const POST = withObservability({ name: 'delivery.assign' }, handler)
