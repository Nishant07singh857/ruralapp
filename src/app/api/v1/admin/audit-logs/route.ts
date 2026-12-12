import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { safeUserSelect } from '@/lib/safe-user'
import { ok, badRequest, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/admin/audit-logs
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')
  const logs = await db.auditLog.findMany({
    include: { actor: { select: safeUserSelect } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return ok({ items: logs, total: logs.length })
}
