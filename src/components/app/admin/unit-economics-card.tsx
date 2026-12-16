'use client'

// Admin unit-economics card (90-day partition F). Real aggregates from
// GET /admin/unit-economics × labelled cost assumptions. Zero orders =>
// honest empty state, never a fabricated per-order figure.

import * as React from 'react'
import { useAdminUnitEconomics } from '@/lib/query/hooks'
import { formatINR } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Wallet } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { EmptyState, ErrorState, LoadingState } from '@/components/app/common/states'
import type { UnitEconomics } from '@/lib/unit-economics'

type Payload = UnitEconomics & { assumptionSource: string; codPaymentsCount: number }

export function UnitEconomicsCard() {
  const t = useT()
  const query = useAdminUnitEconomics<Payload>(30)
  const data = query.data

  return (
    <Card data-testid="unit-economics-card">
      <CardHeader className="pb-2">
        <Eyebrow>{t('admin4.unitEconomics.eyebrow')}</Eyebrow>
        <CardTitle className="mt-1 flex flex-wrap items-center gap-3 text-xl font-medium tracking-tight text-sw-forest">
          <Wallet className="h-4 w-4 text-sw-olive" />{t('admin4.unitEconomics.unitEconomicsLast30Days')}
          {data && <span className="flex items-baseline gap-2"><span className="text-4xl font-medium tabular-nums tracking-tight">{data.ordersCount}</span><span className="text-base font-normal text-sw-muted">{t('admin4.unitEconomics.queueLabel')}</span></span>}
        </CardTitle>
        <CardDescription className="text-base text-sw-muted">
          {t('admin4.unitEconomics.description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {query.isLoading ? (
          <LoadingState message={t('admin4.unitEconomics.loadingUnitEconomics')} />
        ) : query.error || !data ? (
          <ErrorState
            message={query.error ? (query.error as Error).message : t('pat.noData')}
            onRetry={() => void query.refetch()}
          />
        ) : data.ordersCount === 0 ? (
          <EmptyState
            icon={Wallet}
            title={t('admin4.unitEconomics.noOrdersInTheLast30')}
            message={t('admin4.unitEconomics.emptyNote', { amount: formatINR(data.fixedAllocatedPaise) })}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-base">
              <div>
                <div className="text-[13px] text-sw-muted">{t('admin4.unitEconomics.revenueOrder')}</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.revenuePaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-sw-muted">{t('admin4.unitEconomics.costOrder')}</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.costPaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-sw-muted">{t('admin4.unitEconomics.contributionOrder')}</div>
                <div className="font-semibold tabular-nums">
                  {data.perOrder ? formatINR(data.perOrder.contributionPaise) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[13px] text-sw-muted">{t('admin4.unitEconomics.breakEvenOrdersMonth')}</div>
                <div className="font-semibold tabular-nums">
                  {data.breakEvenOrdersPerMonth ?? t('admin4.unitEconomics.noBreakEven')}
                </div>
              </div>
            </div>
            <div className="text-[13px] text-sw-muted">
              {t('admin4.unitEconomics.summary', { orders: data.ordersCount, delivered: data.deliveredCount, gmv: formatINR(data.gmvPaise), revenue: formatINR(data.revenuePaise), cost: formatINR(data.totalCostPaise), wallet: formatINR(data.wallet.netPaise), entries: data.wallet.transactionsCount })}
            </div>
            <ul className="text-[13px] space-y-1">
              {data.costLines.map((line) => (
                <li key={line.key} className="flex justify-between gap-2">
                  <span>
                    {line.label} <span className="text-sw-muted">— {line.basis}</span>
                  </span>
                  <span className="tabular-nums">{formatINR(line.paise)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {data && data.excludedLines.length > 0 && (
          <div className="text-[13px] text-sw-olive">
            {t('admin4.unitEconomics.excluded')} {data.excludedLines.join(' · ')}
          </div>
        )}
        {data && <div className="text-[13px] text-sw-muted">{data.assumptionSource}</div>}
      </CardContent>
    </Card>
  )
}
