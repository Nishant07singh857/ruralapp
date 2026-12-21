import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, roleGate } from '@/lib/api'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseQuery, booleanSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const getQuerySchema = z.object({
  hidden: booleanSchema.optional(),
  moderated: booleanSchema.optional(),
  targetType: z.string().trim().max(100).optional(),
  moderationStatus: z.enum(['APPROVED', 'PENDING_REVIEW', 'HIDDEN', 'REJECTED']).optional(),
  flagged: booleanSchema.optional(),
})

export const runtime = 'nodejs'

// GET /api/v1/admin/reviews — moderation queue.
// Query: moderationStatus (PENDING_REVIEW = the queue), flagged=true
// (abuse-flagged only), hidden, moderated, targetType.
// Default view is the pending queue first: pass moderationStatus
// explicitly, or omit for all reviews newest-first.
async function GETHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const q = parsedQuery.data

  const where: Record<string, unknown> = {}
  if (q.hidden !== undefined) where.hidden = q.hidden
  if (q.moderated !== undefined) where.moderated = q.moderated
  if (q.targetType) where.targetType = q.targetType
  if (q.moderationStatus) where.moderationStatus = q.moderationStatus
  if (q.flagged) where.flags = { not: null }

  let reviews: any[]
  let pendingCount: number | null = null
  try {
    reviews = await dbx.review.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 })
    pendingCount = await dbx.review.count({ where: { moderationStatus: 'PENDING_REVIEW' } })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    const legacyWhere = { ...where }
    delete legacyWhere.moderationStatus
    delete legacyWhere.flags
    reviews = await db.review.findMany({ where: legacyWhere as any, orderBy: { createdAt: 'desc' }, take: 200 })
  }

  const userIds = Array.from(new Set(reviews.map((r) => r.userId)))
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, email: true, role: true },
  })
  const userMap = new Map(users.map((u) => [u.id, u]))
  const items = reviews.map((r) => ({
    ...r,
    flags: typeof r.flags === 'string' ? safeParseFlags(r.flags) : r.flags ?? [],
    user: userMap.get(r.userId) || null,
  }))

  return ok({ items, total: reviews.length, pendingCount })
}

function safeParseFlags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
