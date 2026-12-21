import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getQuerySchema = z.object({
  status: z.string().trim().max(100).optional(),
  category: z.string().trim().max(100).optional(),
  search: z.string().max(500).optional(),
})


export const runtime = 'nodejs'

// GET /api/v1/admin/support/tickets — all tickets (admin)
// Query: status, category, search (subject)
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'])
  if (!gate.session) return gate.response
  const session = gate.session
  const url = new URL(req.url)
  const status = url.searchParams.get('status')
  const category = url.searchParams.get('category')
  const search = url.searchParams.get('search') || ''

  const where: any = {}
  if (status) where.status = status
  if (category) where.category = category
  if (search) where.subject = { contains: search }

  const tickets = await db.supportTicket.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, email: true, role: true } },
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { updatedAt: 'desc' },
    take: 200,
  })
  return ok({ items: tickets, total: tickets.length })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
