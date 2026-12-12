// GET /api/v1/system/timing — admin-only per-route p50/p95/p99 snapshot
// (in-memory rolling window, this instance). Budget: p95 < 800ms.
import { NextRequest } from 'next/server'
import { ok, forbidden, requireRole } from '@/lib/api'
import { apiTimingSnapshot, API_P95_BUDGET_MS } from '@/lib/api-timing'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return forbidden('Admin access required')
  const routes = apiTimingSnapshot()
  return ok({
    budgetP95Ms: API_P95_BUDGET_MS,
    routes,
    overBudget: routes.filter((r) => r.count >= 20 && r.p95Ms > API_P95_BUDGET_MS).map((r) => r.route),
  })
}
