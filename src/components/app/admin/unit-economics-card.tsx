'use client'

// Admin unit-economics card (90-day partition F). Real aggregates from
// GET /admin/unit-economics × labelled cost assumptions. Zero orders =>
// honest empty state, never a fabricated per-order figure.

import * as React from 'react'
import { useAdminUnitEconomics } from '@/lib/query/hooks'
import { formatINR } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Wallet } from 'lucide-react'
import { EmptyState, ErrorState, LoadingState } from '@/components/app/common/states'
import type { UnitEconomics } from '@/lib/unit-economics'

type Payload = UnitEconomics & { assumptionSource: string; codPaymentsCount: number }

export function UnitEconomicsCard() {
  const query = useAdminUnitEconomics<Payload>(30)
  const data = query.data

  return (
    <Card data-testid="unit-economics-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <Wallet className="h-4 w-4 text-primary" />
          Unit economics (last 30 days)
        </CardTitle>
        <CardDescription className="text-xs">
          Per-order infra + vendor cost from real order/payment/wallet aggregates.
          Unit costs are labelled assumptions (docs/COST_MODEL.md), overridable via COST_* env.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isLoading ? (
          <LoadingState message="Loading unit economics…" />
        ) : query.error || !data ? (
          <ErrorState
            message={query.error ? (query.error as Error).message : 'No data'}
            onRetry={() => void query.refetch()}
          />
        ) : data.ordersCount === 0 ? (
          <EmptyState
            icon={Wallet}
            title="No orders in the last 30 days"
            message={`Per-order economics appear with the first real order. Allocated fixed cost for this window is ${formatINR(data.fixedAllocatedPaise)} (assumption).`}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">Revenue / order</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.revenuePaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Cost / order</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.costPaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Contribution / order</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.contributionPaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Break-even orders / month</div>
                <div className="font-semibold tabular-nums">
                  {data.breakEvenOrdersPerMonth ?? '— (variable contribution ≤ 0)'}
                </div>
              </div>
            </div>
            <div className="text-xs text-muted-foreground">
              {data.ordersCount} orders · {data.deliveredCount} delivered · GMV{' '}
              {formatINR(data.gmvPaise)} · revenue (platform + delivery fees){' '}
              {formatINR(data.revenuePaise)} · total cost {formatINR(data.totalCostPaise)} ·
              wallet net {formatINR(data.wallet.netPaise)} ({data.wallet.transactionsCount}{' '}
              ledger entries)
            </div>
            <ul className="text-xs space-y-1">
              {data.costLines.map((line) => (
                <li key={line.key} className="flex justify-between gap-2">
                  <span>
                    {line.label} <span className="text-muted-foreground">— {line.basis}</span>
                  </span>
                  <span className="tabular-nums">{formatINR(line.paise)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {data && data.excludedLines.length > 0 && (
          <div className="text-xs text-amber-700">
            Excluded (not instrumented, never estimated): {data.excludedLines.join(' · ')}
          </div>
        )}
        {data && <div className="text-xs text-muted-foreground">{data.assumptionSource}</div>}
      </CardContent>
    </Card>
  )
}
