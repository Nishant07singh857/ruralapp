import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { haversineKm } from '@/lib/broadcast'
import { estimateEtaMinutes } from '@/lib/delivery-assignment'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, numericSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

const updateLocationHandlerBodySchema = z.object({
  lat: numericSchema.nullable().optional(),
  lng: numericSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const updateLocationHandlerParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/delivery/orders/[id]/location
// Body: { lat, lng }
// Partner GPS ping: updates DeliveryPartnerProfile location (the
// assignment algorithm's freshness input), recomputes Delivery
// etaMinutes from partner->patient distance when patient geo exists,
// and keeps the AuditLog trail. Profile/eta writes are schema-pending
// tolerant; the audit ping always lands.
async function updateLocationHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, updateLocationHandlerParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, updateLocationHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const lat = Number(body.lat)
  const lng = Number(body.lng)
  if (Number.isNaN(lat) || Number.isNaN(lng)) return badRequest('lat and lng (numbers) required')
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return badRequest('Coordinates out of range')

  const order = await db.order.findUnique({
    where: { id },
    select: { id: true, orderCode: true, patient: { select: { latitude: true, longitude: true } }, delivery: { select: { partnerId: true, status: true } } },
  })
  if (!order) return notFound('Order not found')
  if (session.role !== 'ADMIN' && order.delivery?.partnerId !== session.userId) {
    return notFound('Order not found')
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'DELIVERY_LOCATION_PING',
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, lat, lng }),
    },
  })

  // Partner profile location (assignment freshness) — best effort
  // until the profile table is migrated.
  if (order.delivery?.partnerId) {
    await dbx.deliveryPartnerProfile
      .upsert({
        where: { userId: order.delivery.partnerId },
        create: {
          userId: order.delivery.partnerId,
          available: false,
          latitude: lat,
          longitude: lng,
          locationUpdatedAt: new Date(),
        },
        update: { latitude: lat, longitude: lng, locationUpdatedAt: new Date() },
      })
      .catch((err: unknown) => {
        if (!isSchemaPendingError(err)) log.error({ msg: '[delivery.location] profile update failed:', err: err })
      })
  }

  // Live ETA to the patient when both geos are known; never invented.
  let etaMinutes: number | null = null
  const patientGeo = (order as any).patient
  if (patientGeo?.latitude != null && patientGeo?.longitude != null) {
    const km = haversineKm({ latitude: lat, longitude: lng }, patientGeo)
    etaMinutes = estimateEtaMinutes(Number.isFinite(km) ? km : null, { fixedMinutes: 2 })
    if (etaMinutes != null) {
      await db.delivery.update({ where: { orderId: id }, data: { etaMinutes } }).catch(() => undefined)
    }
  }

  return ok({ ok: true, lat, lng, orderId: id, etaMinutes })
}

export const POST = withObservability({ name: 'delivery.orders.updateLocation' }, updateLocationHandler)
