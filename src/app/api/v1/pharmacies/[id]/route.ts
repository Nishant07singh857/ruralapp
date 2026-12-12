import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest } from '@/lib/api'
import { getOrSetCache, invalidateCache } from '@/lib/redis'

export const runtime = 'nodejs'

// GET /api/v1/pharmacies/[id] — pharmacy detail + inventory summary
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    
    // CACHE LOGIC: Try to get from Redis first. If not found, run the DB query and cache for 1 hour.
    const cacheKey = 'pharmacy_dashboard_' + id
    
    const data = await getOrSetCache(cacheKey, async () => {
      const pharmacy = await db.pharmacy.findUnique({ where: { id } })
      if (!pharmacy) return null

      const inventory = await db.inventory.findMany({
        where: { pharmacyId: id },
        include: { medicine: true },
        orderBy: { updatedAt: 'desc' },
      })

      const lowStock = inventory.filter((i) => i.quantity <= 5 && i.availabilityStatus !== 'OUT_OF_STOCK')
      const nearExpiry = inventory.filter((i) => {
        if (!i.expiryDate) return false
        const days = Math.floor((i.expiryDate.getTime() - Date.now()) / 86400000)
        return days < 90
      })

      return {
        pharmacy,
        inventory,
        summary: {
          totalSkus: inventory.length,
          inStock: inventory.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK').length,
          lowStock: lowStock.length,
          nearExpiry: nearExpiry.length,
        },
      }
    }, 3600) // TTL 1 hour

    if (!data) return notFound('Pharmacy not found')
    return ok(data)

  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// PUT /api/v1/pharmacies/[id] — Update Pharmacy (Demonstrates Tareeqa A: Event-Trigger Cache Invalidation)
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const body = await req.json()

    // 1. Update the Main Database (Supabase)
    const updatedPharmacy = await db.pharmacy.update({
      where: { id },
      data: { name: body.name, operatingHours: body.operatingHours } // example fields
    })

    // 2. TAREQQA A: Immediately invalidate the Redis cache!
    // The next GET request will be forced to fetch fresh data from the DB.
    const cacheKey = 'pharmacy_dashboard_' + id
    await invalidateCache(cacheKey)

    return ok(updatedPharmacy)
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

