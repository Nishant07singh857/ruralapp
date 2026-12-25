import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, unauthorized, forbidden, getSession } from '@/lib/api'
import { getOrSetCache, invalidateCache } from '@/lib/redis'
import { pharmacyPublicSelect } from '@/lib/licence'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const putBodySchema = z.object({
  name: z.string().max(10000).nullable().optional(),
  operatingHours: z.string().max(500).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const putParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/pharmacies/[id] — pharmacy detail + inventory summary
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsedParams = parseParams(await params, getParamsSchema)
    if (!parsedParams.ok) return parsedParams.response
    const { id } = parsedParams.data
    
    // CACHE LOGIC: Try to get from Redis first. If not found, run the DB query and cache for 1 hour.
    const cacheKey = 'pharmacy_dashboard_v3_' + id // v3: public select only (no bank/licence/owner fields)
    
    const data = await getOrSetCache(cacheKey, async () => {
      const pharmacy = await db.pharmacy.findUnique({
        where: { id },
        select: pharmacyPublicSelect,
      })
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
    log.error({ msg: 'pharmacies/[id] error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// PUT /api/v1/pharmacies/[id] — Update Pharmacy (Demonstrates Tareeqa A: Event-Trigger Cache Invalidation)
async function PUTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsedParams = parseParams(await params, putParamsSchema)
    if (!parsedParams.ok) return parsedParams.response
    const { id } = parsedParams.data
    const session = await getSession(req)
    if (!session) return unauthorized('Authentication required')

    const existing = await db.pharmacy.findUnique({ where: { id }, select: { userId: true } })
    if (!existing) return notFound('Pharmacy not found')
    const isOwner = !!existing.userId && existing.userId === session.userId
    const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
    if (!isOwner && !isAdmin) return forbidden('You do not own this pharmacy')

    const parsedBody = await parseBody(req, putBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const data: any = {}
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || !body.name.trim()) return badRequest('invalid name')
      data.name = body.name.trim()
    }
    if (body.operatingHours !== undefined) {
      if (typeof body.operatingHours !== 'string') return badRequest('invalid operatingHours')
      data.operatingHours = body.operatingHours
    }
    if (Object.keys(data).length === 0) return badRequest('nothing to update')

    // 1. Update the Main Database (Supabase)
    const updatedPharmacy = await db.pharmacy.update({
      where: { id },
      data,
      select: pharmacyPublicSelect,
    })

    // 2. TAREQQA A: Immediately invalidate the Redis cache!
    // The next GET request will be forced to fetch fresh data from the DB.
    await invalidateCache('pharmacy_dashboard_v3_' + id)
    await invalidateCache('pharmacy_dashboard_v2_' + id)
    await invalidateCache('pharmacy_dashboard_' + id) // clear any pre-fix cached payload too

    return ok(updatedPharmacy)
  } catch (error) {
    log.error({ msg: 'pharmacies/[id] error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}


// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PUT = withApiErrorEnvelope(PUTHandler)
