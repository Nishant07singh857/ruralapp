import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, getSession } from '@/lib/api'
import { labPublicSelect, licenceBlockReason } from '@/lib/licence'
import { isAdminRole, nablBadge } from '@/lib/lab'
import { z } from 'zod'
import { parseQuery, booleanSchema, intStringSchema, latitudeSchema, longitudeSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  lat: latitudeSchema.optional(),
  lng: longitudeSchema.optional(),
  radiusKm: intStringSchema.optional(),
  verifiedOnly: booleanSchema.optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/labs
// Query: lat, lng, radiusKm, verifiedOnly (true|false)
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const url = new URL(req.url)
  const lat = parseFloat(url.searchParams.get('lat') || '')
  const lng = parseFloat(url.searchParams.get('lng') || '')
  const radiusKm = parseInt(url.searchParams.get('radiusKm') || '25')
  // Unverified labs are admin-only information; everyone else always
  // gets the verified (tradeable) list regardless of the query flag.
  const session = await getSession(req)
  const verifiedOnly =
    url.searchParams.get('verifiedOnly') !== 'false' || !isAdminRole(session?.role)

  const where: any = {}
  if (verifiedOnly) where.verificationStatus = 'APPROVED'

  // licenceExpiryDate is fetched only to enforce the trading gate and is
  // stripped before responding; NABL fields join labPublicSelect once the
  // schema lands (E-lab.md) — nablBadge() is defensive until then.
  const labs = await db.lab.findMany({
    where,
    select: { ...labPublicSelect, licenceExpiryDate: true },
    orderBy: { rating: 'desc' },
    take: 200,
  })

  const enriched = labs
    // Verified-only means tradeable: approved AND licence unexpired.
    .filter((l) => !verifiedOnly || licenceBlockReason(l, 'Lab') === null)
    .map(({ licenceExpiryDate: _expiry, ...l }) => {
      let distanceKm: number | null = null
      if (!Number.isNaN(lat) && !Number.isNaN(lng) && l.latitude && l.longitude) {
        distanceKm = haversine(lat, lng, l.latitude, l.longitude)
      }
      return { ...l, nabl: nablBadge(l as never), distanceKm: distanceKm != null ? Number(distanceKm.toFixed(1)) : null }
    })
    .filter((l) => l.distanceKm == null || l.distanceKm <= radiusKm)
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))

  return ok({ items: enriched, total: enriched.length })
}

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
