import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/support/tickets — all tickets (admin)
// Query: status, category, search (subject)
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'])
  if (!session) return badRequest('Admin access required')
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
