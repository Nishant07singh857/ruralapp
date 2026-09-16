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

  const pharmacies = await db.pharmacy.findMany({ where, orderBy: { rating: 'desc' } })

  const enriched = pharmacies
    .map((p) => {
      let distanceKm: number | null = null
      if (!Number.isNaN(lat) && !Number.isNaN(lng) && p.latitude && p.longitude) {
        distanceKm = haversine(lat, lng, p.latitude, p.longitude)
      }
      return { ...p, distanceKm: distanceKm != null ? Number(distanceKm.toFixed(1)) : null }
    })
    .filter((p) => p.distanceKm == null || p.distanceKm <= radiusKm)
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
