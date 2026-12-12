import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { ACTIVE_DELIVERY_STATUSES } from '@/lib/delivery-state'
import { summarizeCod } from '@/lib/delivery-payout'
import { z } from 'zod'
import { parseBody, booleanSchema, latitudeSchema, longitudeSchema, intSchema } from '@/lib/validation'

const postBodySchema = z.object({
  available: booleanSchema.optional(),
  latitude: latitudeSchema.nullable().optional(),
  longitude: longitudeSchema.nullable().optional(),
  // Legacy aliases from the location ping route.
  lat: latitudeSchema.nullable().optional(),
  lng: longitudeSchema.nullable().optional(),
  maxActiveDeliveries: intSchema.nullable().optional(),
  serviceRadiusKm: intSchema.nullable().optional(),
})

export const runtime = 'nodejs'

function schemaPending() {
  return fail(
    { code: 'SCHEMA_PENDING', message: 'Delivery partner profiles are not migrated yet' },
    503,
  )
}

async function profileView(userId: string) {
  const profile = await dbx.deliveryPartnerProfile.findUnique({ where: { userId } })
  const activeDeliveries = await db.delivery.count({
    where: { partnerId: userId, status: { in: [...ACTIVE_DELIVERY_STATUSES] } },
  })
  let codOutstandingPaise: number | null = null
  try {
    const codRows = await dbx.codReconciliation.findMany({
      where: { partnerId: userId, status: { not: 'SETTLED' } },
      take: 500,
    })
    codOutstandingPaise = Number(summarizeCod(codRows).outstandingPaise)
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
  }
  return {
    profile: profile
      ? {
          available: profile.available,
          latitude: profile.latitude,
          longitude: profile.longitude,
          locationUpdatedAt: profile.locationUpdatedAt,
          maxActiveDeliveries: profile.maxActiveDeliveries,
          serviceRadiusKm: profile.serviceRadiusKm,
          rating: profile.rating,
          ratingCount: profile.ratingCount,
          vehicleType: profile.vehicleType ?? null,
        }
      : null,
    activeDeliveries,
    codOutstandingPaise,
  }
}

// GET /api/v1/delivery/partner/availability — own profile + load + COD held.
async function getHandler(req: NextRequest) {
  const session = await requireRole(req, ['DELIVERY_PARTNER'])
  if (!session) return badRequest('Delivery partner authentication required')
  try {
    return ok(await profileView(session.userId))
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

// POST /api/v1/delivery/partner/availability
// Body: { available?, latitude?, longitude?, maxActiveDeliveries?, serviceRadiusKm? }
// Going available REQUIRES a fresh location in the same call (or one
// already on file within the stale window) — the assignment algorithm
// excludes stale locations, so accepting "available" without geo
// would silently make the partner unassignable.
async function postHandler(req: NextRequest) {
  const session = await requireRole(req, ['DELIVERY_PARTNER'])
  if (!session) return badRequest('Delivery partner authentication required')
  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const latitude = body.latitude ?? body.lat ?? undefined
  const longitude = body.longitude ?? body.lng ?? undefined
  if ((latitude == null) !== (longitude == null)) {
    return badRequest('latitude and longitude must be sent together')
  }
  if (body.maxActiveDeliveries != null && (body.maxActiveDeliveries < 1 || body.maxActiveDeliveries > 10)) {
    return badRequest('maxActiveDeliveries must be between 1 and 10')
  }
  if (body.serviceRadiusKm != null && (body.serviceRadiusKm < 1 || body.serviceRadiusKm > 50)) {
    return badRequest('serviceRadiusKm must be between 1 and 50')
  }

  try {
    const existing = await dbx.deliveryPartnerProfile.findUnique({ where: { userId: session.userId } })
    const staleMs = (Number(process.env.DELIVERY_LOCATION_STALE_MIN) || 15) * 60_000
    const hasFreshLocation =
      latitude != null ||
      (existing?.latitude != null &&
        existing?.locationUpdatedAt &&
        Date.now() - new Date(existing.locationUpdatedAt).getTime() <= staleMs)
    if (body.available === true && !hasFreshLocation) {
      return badRequest(
        'Share your current location to go available',
        'LOCATION_REQUIRED',
      )
    }
    const data: Record<string, unknown> = {}
    if (body.available !== undefined) data.available = body.available
    if (latitude != null && longitude != null) {
      data.latitude = latitude
      data.longitude = longitude
      data.locationUpdatedAt = new Date()
    }
    if (body.maxActiveDeliveries != null) data.maxActiveDeliveries = body.maxActiveDeliveries
    if (body.serviceRadiusKm != null) data.serviceRadiusKm = body.serviceRadiusKm
    if (Object.keys(data).length === 0) return badRequest('Nothing to update')

    await dbx.deliveryPartnerProfile.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, available: false, ...data },
      update: data,
    })
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'DELIVERY_AVAILABILITY_UPDATE',
        resourceType: 'User',
        resourceId: session.userId,
        // No exact coordinates in the audit log beyond what the
        // location-ping route already records per order.
        metadata: JSON.stringify({ available: body.available ?? null, hasLocation: latitude != null }),
      },
    }).catch(() => undefined)
    return ok(await profileView(session.userId))
  } catch (err) {
    if (isSchemaPendingError(err)) return schemaPending()
    throw err
  }
}

export const GET = withObservability({ name: 'delivery.partner.availability.get' }, getHandler)
export const POST = withObservability({ name: 'delivery.partner.availability.post' }, postHandler)
