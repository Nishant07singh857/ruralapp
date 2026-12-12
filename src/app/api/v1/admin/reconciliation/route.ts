import { NextRequest } from 'next/server'
import { ok, badRequest, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { runReconciliation } from '@/lib/settlement'

export const runtime = 'nodejs'

const getQuerySchema = z.object({
  from: z.string().max(64).optional(),
  to: z.string().max(64).optional(),
})

// GET /api/v1/admin/reconciliation?from=&to= — orders vs payments vs
// settlements/payouts/ledger mismatch report (admin only). Read-only:
// it reports mismatches, it never auto-fixes money.
export async function GET(req: NextRequest) {
  const parsed = parseQuery(req, getQuerySchema)
  if (!parsed.ok) return parsed.response
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin access required')

  const from = parsed.data.from ? new Date(parsed.data.from) : undefined
  const to = parsed.data.to ? new Date(parsed.data.to) : undefined
  if (from && Number.isNaN(from.getTime())) return badRequest('from is not a valid date')
  if (to && Number.isNaN(to.getTime())) return badRequest('to is not a valid date')
  if (from && to && from >= to) return badRequest('from must be before to')

  const { from: fromUsed, to: toUsed, report } = await runReconciliation({ from, to })
  const num = (v: bigint | null) => (v === null ? null : Number(v))
  return ok({
    from: fromUsed,
    to: toUsed,
    ok: report.ok,
    mismatches: report.mismatches.map((m) => ({
      type: m.type,
      referenceId: m.referenceId,
      expectedPaise: num(m.expectedPaise),
      actualPaise: num(m.actualPaise),
      diffPaise: num(m.diffPaise),
      detail: m.detail,
    })),
    totals: {
      deliveredOrders: report.totals.deliveredOrders,
      deliveredOrderTotalPaise: Number(report.totals.deliveredOrderTotalPaise),
      successPayments: report.totals.successPayments,
      successPaymentTotalPaise: Number(report.totals.successPaymentTotalPaise),
      settlements: report.totals.settlements,
      settlementNetPayablePaise: Number(report.totals.settlementNetPayablePaise),
      paidPayouts: report.totals.paidPayouts,
      paidPayoutTotalPaise: Number(report.totals.paidPayoutTotalPaise),
    },
  })
}
