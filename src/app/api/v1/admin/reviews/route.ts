import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/reviews — all reviews for moderation
// Query: hidden (true/false), moderated (true/false), targetType
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const url = new URL(req.url)
  const hidden = url.searchParams.get('hidden')
  const moderated = url.searchParams.get('moderated')
  const targetType = url.searchParams.get('targetType')

  const where: any = {}
  if (hidden === 'true') where.hidden = true
  else if (hidden === 'false') where.hidden = false
  if (moderated === 'true') where.moderated = true
  else if (moderated === 'false') where.moderated = false
  if (targetType) where.targetType = targetType

  const reviews = await db.review.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200,
  })

  // Fetch user info for each review (Review has no relation defined, so we resolve manually)
  const userIds = Array.from(new Set(reviews.map((r) => r.userId)))
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, email: true, role: true },
  })
  const userMap = new Map(users.map((u) => [u.id, u]))
  const items = reviews.map((r) => ({ ...r, user: userMap.get(r.userId) || null }))

  return ok({ items, total: reviews.length })
}
