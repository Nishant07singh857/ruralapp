import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest } from '@/lib/api'
import { z } from 'zod'
import { parseParams, parseQuery, idSchema, latitudeSchema, longitudeSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  lat: latitudeSchema.optional(),
  lng: longitudeSchema.optional(),
})

const getParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/medicines/[id] — medicine detail + aggregated availability across pharmacies
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const medicine = await db.medicine.findUnique({ where: { id } })
  if (!medicine) return notFound('Medicine not found')

  // Aggregate inventory across all approved pharmacies (with distance if user supplied coords)
  const url = new URL(req.url)
  const userLat = parseFloat(url.searchParams.get('lat') || '')
  const userLng = parseFloat(url.searchParams.get('lng') || '')

  const inventory = await db.inventory.findMany({
    where: { medicineId: id, pharmacy: { verificationStatus: 'APPROVED' } },
    include: { pharmacy: true },
  })

  const results = inventory
    .filter((i) => i.pharmacy)
    .map((i) => {
      let distanceKm: number | null = null
      let etaMinutes: number | null = null
      if (!Number.isNaN(userLat) && !Number.isNaN(userLng) && i.pharmacy.latitude && i.pharmacy.longitude) {
        distanceKm = haversine(userLat, userLng, i.pharmacy.latitude, i.pharmacy.longitude)
        etaMinutes = Math.round((distanceKm / 20) * 60) + 10 // ~20km/h + 10 min prep
      }
      return {
        pharmacyId: i.pharmacyId,
        pharmacyName: i.pharmacy.name,
        pharmacyRating: i.pharmacy.rating,
        pharmacyAddress: i.pharmacy.address,
        city: i.pharmacy.city,
        distanceKm,
        etaMinutes,
        quantity: i.quantity,
        mrp: i.mrp,
        sellingPrice: i.sellingPrice,
        availabilityStatus: i.availabilityStatus,
        expiryDate: i.expiryDate,
        updatedAt: i.updatedAt,
        batchNumber: i.batchNumber,
      }
    })
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))

  return ok({ medicine, availability: results })
}

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371 // km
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
