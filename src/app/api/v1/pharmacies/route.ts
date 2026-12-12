import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/pharmacies
// Query: lat, lng, radiusKm, verifiedOnly (true|false), status
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const lat = parseFloat(url.searchParams.get('lat') || '')
  const lng = parseFloat(url.searchParams.get('lng') || '')
  const radiusKm = parseInt(url.searchParams.get('radiusKm') || '20')
  const verifiedOnly = url.searchParams.get('verifiedOnly') !== 'false'
  const status = url.searchParams.get('status')

  const where: any = {}
  if (verifiedOnly) where.verificationStatus = 'APPROVED'
  if (status) where.verificationStatus = status

  let items: any[] = []
  if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
    const statusFilter = verifiedOnly ? 'APPROVED' : (status || null)
    
    let rawQuery = `
      SELECT *, 
      (6371 * acos(cos(radians(${lat})) * cos(radians("latitude")) * cos(radians("longitude") - radians(${lng})) + sin(radians(${lat})) * sin(radians("latitude")))) AS "distanceKm"
      FROM "Pharmacy"
      WHERE "latitude" IS NOT NULL AND "longitude" IS NOT NULL
    `
    if (statusFilter) {
      rawQuery += ` AND "verificationStatus" = '${statusFilter}'`
    }
    rawQuery += ` AND (6371 * acos(cos(radians(${lat})) * cos(radians("latitude")) * cos(radians("longitude") - radians(${lng})) + sin(radians(${lat})) * sin(radians("latitude")))) <= ${radiusKm} ORDER BY "distanceKm" ASC LIMIT 100`

    items = await db.$queryRawUnsafe(rawQuery)
  } else {
    items = await db.pharmacy.findMany({ where, orderBy: { rating: 'desc' }, take: 100 })
  }

  return ok({ items, total: items.length })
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

