import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/labs
// Query: lat, lng, radiusKm, verifiedOnly (true|false)
export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const lat = parseFloat(url.searchParams.get('lat') || '')
  const lng = parseFloat(url.searchParams.get('lng') || '')
  const radiusKm = parseInt(url.searchParams.get('radiusKm') || '25')
  const verifiedOnly = url.searchParams.get('verifiedOnly') !== 'false'

  const where: any = {}
  if (verifiedOnly) where.verificationStatus = 'APPROVED'

  const labs = await db.lab.findMany({
    where,
    orderBy: { rating: 'desc' },
  })

  const enriched = labs
    .map((l) => {
      let distanceKm: number | null = null
      if (!Number.isNaN(lat) && !Number.isNaN(lng) && l.latitude && l.longitude) {
        distanceKm = haversine(lat, lng, l.latitude, l.longitude)
      }
      return { ...l, distanceKm: distanceKm != null ? Number(distanceKm.toFixed(1)) : null }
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
