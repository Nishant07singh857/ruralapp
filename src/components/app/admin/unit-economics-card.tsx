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
        <CardTitle className="mt-1 flex flex-wrap items-center gap-3 text-xl font-bold tracking-tight text-sw-forest">
          <Wallet className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.unitEconomics.unitEconomicsLast30Days')}
          {data && <span className="flex items-baseline gap-2"><span className="text-3xl font-bold tabular-nums tracking-tight">{data.ordersCount}</span><span className="text-base font-normal text-sw-muted">{t('admin4.unitEconomics.queueLabel')}</span></span>}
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
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: t('admin4.unitEconomics.revenueOrder'), value: data.perOrder ? formatINR(data.perOrder.revenuePaise) : '—', tone: 'bg-sw-mint' },
                { label: t('admin4.unitEconomics.costOrder'), value: data.perOrder ? formatINR(data.perOrder.costPaise) : '—', tone: 'bg-sw-sage' },
                {
                  label: t('admin4.unitEconomics.contributionOrder'),
                  value: data.perOrder ? formatINR(data.perOrder.contributionPaise) : '—',
                  tone: data.perOrder && data.perOrder.contributionPaise < 0 ? 'bg-destructive/10' : 'bg-sw-lime',
                },
                { label: t('admin4.unitEconomics.breakEvenOrdersMonth'), value: data.breakEvenOrdersPerMonth ?? t('admin4.unitEconomics.noBreakEven'), tone: 'bg-sw-sage' },
              ].map((m) => (
                <div key={m.label} className={`min-w-0 rounded-[1.25rem] p-4 ${m.tone}`}>
                  <div className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{m.label}</div>
                  <div className="mt-1 break-words text-2xl font-medium tabular-nums tracking-tight text-sw-forest sm:text-3xl">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-base leading-relaxed text-sw-muted">
              {t('admin4.unitEconomics.summary', { orders: data.ordersCount, delivered: data.deliveredCount, gmv: formatINR(data.gmvPaise), revenue: formatINR(data.revenuePaise), cost: formatINR(data.totalCostPaise), wallet: formatINR(data.wallet.netPaise), entries: data.wallet.transactionsCount })}
            </div>
            <ul className="divide-y divide-sw-hairline">
              {data.costLines.map((line) => (
                <li key={line.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-base">
                  <span className="min-w-0">
                    <span className="font-medium text-sw-ink">{line.label}</span>
                    <span className="block text-[13px] text-sw-muted sm:inline"> — {line.basis}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-sw-forest">{formatINR(line.paise)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {data && data.excludedLines.length > 0 && (
          <div className="text-base font-medium text-sw-forest">
            {t('admin4.unitEconomics.excluded')} {data.excludedLines.join(' · ')}
          </div>
        )}
        {data && <div className="text-[13px] text-sw-muted">{data.assumptionSource}</div>}
      </CardContent>
    </Card>
  )
}
