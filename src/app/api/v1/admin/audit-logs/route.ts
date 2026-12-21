import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, badRequest, roleGate } from '@/lib/api'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const MAX_PAGE_SIZE = 200
const DEFAULT_PAGE_SIZE = 50

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

// GET /api/v1/admin/audit-logs?page=1&pageSize=50&actorId=<userId>
//     &actorRole=ADMIN&action=ORDER&resourceType=Order&from=<iso>&to=<iso>
// Paginated + user-filterable (audit item 49 — pehle sirf latest 200).
// `total` is the full filtered count, not the page length.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response

  const params = req.nextUrl.searchParams
  const page = clampInt(params.get('page'), 1, 1, 100_000)
  const pageSize = clampInt(params.get('pageSize'), DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE)
  const actorId = params.get('actorId')?.trim() || undefined
  const actorRole = params.get('actorRole')?.trim() || undefined
  const action = params.get('action')?.trim() || undefined
  const resourceType = params.get('resourceType')?.trim() || undefined
  const fromRaw = params.get('from')
  const toRaw = params.get('to')
  const from = fromRaw ? new Date(fromRaw) : undefined
  const to = toRaw ? new Date(toRaw) : undefined
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    return badRequest('Invalid from/to date')
  }

  const where = {
    ...(actorId ? { actorId } : {}),
    ...(actorRole ? { actorRole } : {}),
    ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
  }

  const [total, items] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      include: { actor: { select: safeUserSelect } },
      orderBy: [{ createdAt: 'desc' }, { seq: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ])

  return ok({
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
