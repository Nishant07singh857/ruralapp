import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { z } from 'zod'
import { parseBody, latitudeSchema, longitudeSchema, numericSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { INDIA_RADIUS_KM, normalizeRadiusKm } from '@/lib/broadcast'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  query: z.string().trim().min(1).max(500),
  lat: latitudeSchema.nullable().optional(),
  lng: longitudeSchema.nullable().optional(),
  radiusKm: numericSchema.nullable().optional(),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/).nullable().optional(),
  sortBy: z.enum(['distance', 'price']).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/medicines/search
// Body: { query, lat?, lng?, pincode?, radiusKm?, sortBy?: 'distance'|'price' }
// Search flow (separate from parchi feed): medicine name -> every
// matching medicine + available pharmacies with stock + price +
// distance, so the patient compares price and books. Radius min/default
// 50 km, widen-able to 100/200/500/10000 (Poora India = all APPROVED
// pharmacies, geo or not). Without coords, pincode prefix narrows.
async function POSTHandler(req: NextRequest) {
  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const q = (body.query || '').toString().toLowerCase().trim() .replace(/[%_\\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!q) return badRequest('query is required')

  const userLat = body.lat != null ? Number(body.lat) : null
  const userLng = body.lng != null ? Number(body.lng) : null
  if ((userLat == null) !== (userLng == null)) return badRequest('lat and lng must be provided together')
  if (userLat != null && (Number.isNaN(userLat) || Number.isNaN(userLng) || userLat < -90 || userLat > 90 || userLng! < -180 || userLng! > 180)) {
    return badRequest('invalid lat/lng')
  }
  const radiusKm = normalizeRadiusKm(body.radiusKm != null ? Number(body.radiusKm) : null)
  const india = radiusKm >= INDIA_RADIUS_KM

  // 1. Find matching medicines
  const medicines = await db.medicine.findMany({
    where: {
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { genericName: { contains: q, mode: 'insensitive' } },
        { composition: { contains: q, mode: 'insensitive' } },
        { manufacturer: { contains: q, mode: 'insensitive' } },
        { category: { contains: q, mode: 'insensitive' } },
      ],
    },
    take: 30,
  })

  if (medicines.length === 0) return ok({ medicines: [], results: [] })

  // 2. Find nearby approved pharmacies using raw SQL (Haversine)
  let nearbyPharmacyIds: string[] = []
  if (userLat != null && userLng != null && !india) {
    // Parameterised tagged template — user input is bound, never interpolated.
    const nearbyPharmacies = await db.$queryRaw<any[]>`
      SELECT id FROM "Pharmacy"
      WHERE "verificationStatus" = 'APPROVED'
      AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL
      AND (
        6371 * acos(LEAST(1.0::double precision, GREATEST(-1.0::double precision,
          cos(radians(${userLat}::double precision)) * cos(radians("latitude")) *
          cos(radians("longitude") - radians(${userLng}::double precision)) +
          sin(radians(${userLat}::double precision)) * sin(radians("latitude"))
        )))
      ) <= ${radiusKm}::double precision
    `
    nearbyPharmacyIds = nearbyPharmacies.map(p => p.id)
  }

  // 3. Find inventory ONLY in those nearby pharmacies
  const hasCoords = userLat != null && userLng != null
  const pincode = typeof body.pincode === 'string' ? body.pincode : null
  const inventory = await db.inventory.findMany({
    where: {
      medicineId: { in: medicines.map((m) => m.id) },
      // Coords given but nobody nearby = no inventory, never "all
      // pharmacies" dressed up as nearby. PIN code narrows by area
      // prefix when GPS is unavailable/denied.
      pharmacyId: hasCoords && !india ? { in: nearbyPharmacyIds } : undefined,
      pharmacy: {
        verificationStatus: 'APPROVED',
        ...(!hasCoords && !india && pincode ? { pincode: { startsWith: pincode.slice(0, 3) } } : {}),
      },
    },
    include: {
      pharmacy: { select: { id: true, name: true, rating: true, address: true, city: true, latitude: true, longitude: true } },
      medicine: true,
    },
  })

  // 3. Build results grouped by medicine
  const results: any[] = []
  for (const med of medicines) {
    const pharmInv = inventory.filter((i) => i.medicineId === med.id)
    const pharmacies = pharmInv
      .map((i) => {
        let distanceKm: number | null = null
        let etaMinutes: number | null = null
        let withinRadius = true
        if (userLat != null && userLng != null && i.pharmacy.latitude && i.pharmacy.longitude) {
          distanceKm = haversine(userLat, userLng, i.pharmacy.latitude, i.pharmacy.longitude)
          etaMinutes = Math.round((distanceKm / 20) * 60) + 10
          if (distanceKm > radiusKm) withinRadius = false
        }
        return {
          pharmacyId: i.pharmacyId,
          pharmacyName: i.pharmacy.name,
          pharmacyRating: i.pharmacy.rating,
          pharmacyAddress: i.pharmacy.address,
          city: i.pharmacy.city,
          distanceKm: distanceKm != null ? Number(distanceKm.toFixed(1)) : null,
          etaMinutes,
          withinRadius,
          quantity: i.quantity,
          mrp: i.mrp,
          sellingPrice: i.sellingPrice,
          availabilityStatus: i.availabilityStatus,
          updatedAt: i.updatedAt,
        }
      })
      .sort((a, b) => body.sortBy === 'price'
        // Cheapest first (out-of-stock last), distance breaks ties.
        ? (a.availabilityStatus === 'OUT_OF_STOCK' ? 1 : 0) - (b.availabilityStatus === 'OUT_OF_STOCK' ? 1 : 0)
          || Number(a.sellingPrice) - Number(b.sellingPrice)
          || (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999)
        : (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999))

    results.push({
      medicine: med,
      available: pharmacies.some((p) => p.availabilityStatus === 'AVAILABLE' || p.availabilityStatus === 'LIMITED'),
      pharmacyCount: pharmacies.filter((p) => p.availabilityStatus !== 'OUT_OF_STOCK' && p.withinRadius).length,
      pharmacies,
    })
  }

  results.sort((a, b) => {
    if (a.available !== b.available) return a.available ? -1 : 1
    return a.medicine.name.localeCompare(b.medicine.name)
  })

  return ok({ medicines, results })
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
export const POST = withApiErrorEnvelope(POSTHandler)
