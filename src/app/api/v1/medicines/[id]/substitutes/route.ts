import { NextRequest } from 'next/server'
import { ok, notFound } from '@/lib/api'
import { z } from 'zod'
import { parseParams, parseQuery, idSchema, intStringSchema, booleanSchema } from '@/lib/validation'
import { fetchMedicineById, fetchSubstitutes } from '@/lib/generic-substitutes-server'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const paramsSchema = z.object({ id: idSchema })
const querySchema = z.object({
  limit: intStringSchema.optional(),
  includeRelated: booleanSchema.optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/medicines/[id]/substitutes
// Public catalogue comparison only: same composition+strength+form options
// ranked by price, Schedule X excluded, Schedule H/H1 flagged as requiring
// pharmacist confirmation + valid prescription. No stock, pharmacy pricing
// or PII is exposed. This endpoint never authorises a substitution — see
// POST .../substitutes/confirm (pharmacist-only) and the schedule gate.
async function GETHandler(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const parsedQuery = parseQuery(req, querySchema)
  if (!parsedQuery.ok) return parsedQuery.response

  const source = await fetchMedicineById(parsedParams.data.id)
  if (!source) return notFound('Medicine not found')

  const url = new URL(req.url)
  const limitRaw = parseInt(url.searchParams.get('limit') || '20', 10)
  const limit = Number.isNaN(limitRaw) ? 20 : Math.min(Math.max(limitRaw, 1), 50)
  const includeRelated = url.searchParams.get('includeRelated') !== 'false'

  const result = await fetchSubstitutes(source, {
    limit,
    relatedLimit: includeRelated ? 10 : 0,
  })
  return ok(result)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
