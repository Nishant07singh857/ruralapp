import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'

export const runtime = 'nodejs'

// POST /api/v1/medicines/search
// Body: { query, lat?, lng?, pincode?, radiusKm?, prescriptionRequired?, sortBy? }
// Returns matching medicines + per-pharmacy availability with distance/eta/price
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({} as any))
  const q = (body.query || '').toString().toLowerCase().trim()
  if (!q) return badRequest('query is required')

  const userLat = body.lat != null ? Number(body.lat) : null
  const userLng = body.lng != null ? Number(body.lng) : null
  const radiusKm = Math.min(body.radiusKm != null ? Number(body.radiusKm) : 15, 100)

  // 1. Find matching medicines
  const medicines = await db.medicine.findMany({
    where: {
      OR: [
        { name: { contains: q } },
        { genericName: { contains: q } },
        { composition: { contains: q } },
        { manufacturer: { contains: q } },
        { category: { contains: q } },
      ],
    },
    take: 30,
  })

  if (medicines.length === 0) return ok({ medicines: [], results: [] })

  // 2. Find nearby approved pharmacies using raw SQL (Haversine)
  let nearbyPharmacyIds: string[] = []
  if (userLat != null && userLng != null) {
    const nearbyPharmacies = await db.$queryRawUnsafe<any[]>(`
      SELECT id FROM "Pharmacy"
      WHERE "verificationStatus" = 'APPROVED'
      AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL
      AND (
        6371 * acos(
          cos(radians(${userLat})) * cos(radians("latitude")) *
          cos(radians("longitude") - radians(${userLng})) +
          sin(radians(${userLat})) * sin(radians("latitude"))
        )
      ) <= ${radiusKm}
    `)
    nearbyPharmacyIds = nearbyPharmacies.map(p => p.id)
  }

  // 3. Find inventory ONLY in those nearby pharmacies
  const inventory = await db.inventory.findMany({
    where: { 
      medicineId: { in: medicines.map((m) => m.id) }, 
      pharmacyId: nearbyPharmacyIds.length > 0 ? { in: nearbyPharmacyIds } : undefined,
      pharmacy: { verificationStatus: 'APPROVED' }
    },
    include: { pharmacy: true, medicine: true },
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
      .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999))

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

