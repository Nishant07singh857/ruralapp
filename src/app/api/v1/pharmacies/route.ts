import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseQuery, booleanSchema, intStringSchema, latitudeSchema, longitudeSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  lat: latitudeSchema.optional(),
  lng: longitudeSchema.optional(),
  radiusKm: intStringSchema.optional(),
  verifiedOnly: booleanSchema.optional(),
  status: z.string().trim().max(100).optional(),
  sort: z.enum(['distance', 'rating']).optional(),
})


export const runtime = 'nodejs'

const ALLOWED_STATUSES = ['PENDING', 'APPROVED', 'REJECTED']

// Explicit public columns only — never bankAccount / drugLicenseNumber / userId.
const publicPharmacySelect = {
  id: true, name: true, ownerName: true, address: true, pincode: true,
  city: true, state: true, latitude: true, longitude: true,
  operatingHours: true, serviceRadiusKm: true, rating: true,
  verificationStatus: true, verifiedAt: true, createdAt: true, updatedAt: true,
} as const

// GET /api/v1/pharmacies
// Query: lat, lng, radiusKm, verifiedOnly (true|false), status
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const url = new URL(req.url)
  const latParam = url.searchParams.get('lat')
  const lngParam = url.searchParams.get('lng')
  const lat = latParam == null ? NaN : parseFloat(latParam)
  const lng = lngParam == null ? NaN : parseFloat(lngParam)
  const radiusRaw = parseInt(url.searchParams.get('radiusKm') || '20')
  const radiusKm = Number.isNaN(radiusRaw) ? 20 : Math.min(Math.max(radiusRaw, 1), 100)
  const verifiedOnly = url.searchParams.get('verifiedOnly') !== 'false'
  const status = url.searchParams.get('status')

  if (status && !ALLOWED_STATUSES.includes(status)) return badRequest('invalid status')
  const hasGeo = latParam != null || lngParam != null
  if (hasGeo && (Number.isNaN(lat) || Number.isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)) {
    return badRequest('invalid lat/lng')
  }

  // Public list: APPROVED only. PENDING/REJECTED pharmacies (owner/address)
  // are admin-only data — never honour a client status filter here.
  const statusFilter = 'APPROVED'

  let items: any[] = []
  if (hasGeo) {
    // Parameterised tagged template — user input is bound, never interpolated.
    items = await db.$queryRaw<any[]>`
      SELECT "id", "name", "ownerName", "address", "pincode", "city", "state",
        "latitude", "longitude", "operatingHours", "serviceRadiusKm", "rating",
        "verificationStatus", "verifiedAt", "createdAt", "updatedAt",
        (6371 * acos(LEAST(1.0::double precision, GREATEST(-1.0::double precision,
          cos(radians(${lat}::double precision)) * cos(radians("latitude")) *
          cos(radians("longitude") - radians(${lng}::double precision)) +
          sin(radians(${lat}::double precision)) * sin(radians("latitude")))))) AS "distanceKm"
      FROM "Pharmacy"
      WHERE "latitude" IS NOT NULL AND "longitude" IS NOT NULL
        AND (${statusFilter}::text IS NULL OR "verificationStatus" = ${statusFilter}::text)
        AND (6371 * acos(LEAST(1.0::double precision, GREATEST(-1.0::double precision,
          cos(radians(${lat}::double precision)) * cos(radians("latitude")) *
          cos(radians("longitude") - radians(${lng}::double precision)) +
          sin(radians(${lat}::double precision)) * sin(radians("latitude")))))) <= ${radiusKm}::double precision
      ORDER BY "distanceKm" ASC
      LIMIT 100`
  } else {
    // rating is the bayesian average of verified reviews (see
    // src/lib/reviews.ts); ratingCount is schema-pending tolerant.
    try {
      items = await dbx.pharmacy.findMany({
        where: statusFilter ? { verificationStatus: statusFilter } : {},
        select: { ...publicPharmacySelect, ratingCount: true },
        orderBy: { rating: 'desc' },
        take: 100,
      })
    } catch (err) {
      if (!isSchemaPendingError(err)) throw err
      items = await db.pharmacy.findMany({
        where: statusFilter ? { verificationStatus: statusFilter } : {},
        select: publicPharmacySelect,
        orderBy: { rating: 'desc' },
        take: 100,
      })
    }
  }

  // rankingScore = stored bayesian rating; exposed explicitly so
  // clients sort/display on the verified-review score, not raw stars.
  items = items.map((item: any) => ({
    ...item,
    ratingCount: item.ratingCount ?? null,
    rankingScore: item.rating ?? 0,
  }))
  if (parsedQuery.data.sort === 'rating') {
    items.sort(
      (a: any, b: any) =>
        b.rankingScore - a.rankingScore ||
        (b.ratingCount ?? 0) - (a.ratingCount ?? 0) ||
        (a.distanceKm ?? Number.POSITIVE_INFINITY) - (b.distanceKm ?? Number.POSITIVE_INFINITY),
    )
  }

  return ok({ items, total: items.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
