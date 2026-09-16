import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/medicines/[id] — medicine detail + aggregated availability across pharmacies
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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
