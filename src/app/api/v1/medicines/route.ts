import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest } from '@/lib/api'
import { z } from 'zod'
import { parseQuery, booleanSchema, intStringSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  q: z.string().max(500).optional(),
  category: z.string().trim().max(100).optional(),
  prescriptionRequired: booleanSchema.optional(),
  limit: intStringSchema.optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/medicines
// Query: q (search), category, prescriptionRequired (true|false), limit, page
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const url = new URL(req.url)
  const q = url.searchParams.get('q')?.toLowerCase().trim() || '' .replace(/[%_\\]/g, ' ').replace(/\s+/g, ' ').trim()
  const category = url.searchParams.get('category') || ''
  const rxReq = url.searchParams.get('prescriptionRequired')
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '50'), 200)

  const where: any = {}
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { genericName: { contains: q, mode: 'insensitive' } },
      { composition: { contains: q, mode: 'insensitive' } },
      { manufacturer: { contains: q, mode: 'insensitive' } },
      { category: { contains: q, mode: 'insensitive' } },
    ]
  }
  if (category) where.category = category
  if (rxReq === 'true') where.prescriptionRequired = true
  if (rxReq === 'false') where.prescriptionRequired = false

  const medicines = await db.medicine.findMany({
    where,
    orderBy: { name: 'asc' },
    take: limit,
  })
  if (q) void emitEvent({ event: 'search_performed', aggregateType: 'search', aggregateId: 'anonymous', metadata: { resultCountBucket: medicines.length === 0 ? '0' : medicines.length <= 5 ? '1-5' : medicines.length <= 20 ? '6-20' : '21+' } })
  return ok({ items: medicines, total: medicines.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
