import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  status: z.string().trim().max(100).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/pharmacies — list pharmacies (incl. pending)
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const where: any = {}
  if (status) where.verificationStatus = status
  const pharmacies = await db.pharmacy.findMany({ where, include: { user: { select: safeUserSelect } }, orderBy: { createdAt: 'desc' }, take: 200 })
  return ok({ items: pharmacies, total: pharmacies.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
