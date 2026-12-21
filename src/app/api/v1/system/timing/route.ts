// GET /api/v1/system/timing — admin-only per-route p50/p95/p99 snapshot
// (in-memory rolling window, this instance). Budget: p95 < 800ms.
import { NextRequest } from 'next/server'
import { ok, roleGate } from '@/lib/api'
import { apiTimingSnapshot, API_P95_BUDGET_MS } from '@/lib/api-timing'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const routes = apiTimingSnapshot()
  return ok({
    budgetP95Ms: API_P95_BUDGET_MS,
    routes,
    overBudget: routes.filter((r) => r.count >= 20 && r.p95Ms > API_P95_BUDGET_MS).map((r) => r.route),
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
