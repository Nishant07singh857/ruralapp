'use client'

// Admin unit-economics card (90-day partition F). Real aggregates from
// GET /admin/unit-economics × labelled cost assumptions. Zero orders =>
// honest empty state, never a fabricated per-order figure.

import * as React from 'react'
import { useAdminUnitEconomics } from '@/lib/query/hooks'
import { formatINR } from '@/lib/money'
import { Wallet } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { BarRow, SkeletonRows, KpiGrid, safeNum, safeArr } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { StatHero } from '@/components/design/stat-hero'
import { EmptyArt } from '@/components/design/empty-art'
import { ErrorState } from '@/components/app/common/states'
import type { UnitEconomics } from '@/lib/unit-economics'
import { friendlyError } from '@/lib/friendly-error'

type Payload = UnitEconomics & { assumptionSource: string; codPaymentsCount: number }

export function UnitEconomicsCard() {
  const t = useT()
  const query = useAdminUnitEconomics<Payload>(30)
  const raw: any = query.data
  const data: Payload | undefined = raw ? {
    ...raw,
    ordersCount: safeNum(raw.ordersCount), deliveredCount: safeNum(raw.deliveredCount),
    gmvPaise: safeNum(raw.gmvPaise), revenuePaise: safeNum(raw.revenuePaise),
    totalCostPaise: safeNum(raw.totalCostPaise), fixedAllocatedPaise: safeNum(raw.fixedAllocatedPaise),
    breakEvenOrdersPerMonth: raw.breakEvenOrdersPerMonth == null ? null : safeNum(raw.breakEvenOrdersPerMonth),
    perOrder: raw.perOrder ? {
      revenuePaise: safeNum(raw.perOrder.revenuePaise), costPaise: safeNum(raw.perOrder.costPaise),
      contributionPaise: safeNum(raw.perOrder.contributionPaise),
    } : null,
    wallet: { netPaise: safeNum(raw.wallet?.netPaise), transactionsCount: safeNum(raw.wallet?.transactionsCount) },
    costLines: safeArr<any>(raw.costLines).filter(Boolean)
      .map((l) => ({ ...l, label: l.label || '—', basis: l.basis || '', paise: safeNum(l.paise) })),
    excludedLines: safeArr<string>(raw.excludedLines).filter(Boolean),
    assumptionSource: raw.assumptionSource || '',
  } : undefined

  return (
    <div data-testid="unit-economics-card">
    <SectionCard
      eyebrow={t('admin4.unitEconomics.eyebrow')}
      title={(
        <span className="inline-flex items-center gap-2.5">
          <Wallet className="size-6 shrink-0 text-sw-olive" aria-hidden="true" />
          {t('admin4.unitEconomics.unitEconomicsLast30Days')}
        </span>
      )}
      action={data ? (
        <span className="rounded-full bg-sw-forest px-3.5 py-1.5 text-base font-bold tabular-nums text-sw-lime">
          {data.ordersCount} {t('admin6.unitEconomics.ordersLabel')}
        </span>
      ) : undefined}
    >
      <p className="-mt-1 mb-4 text-base text-sw-muted">{t('admin4.unitEconomics.description')}</p>
      <div className="space-y-3">
        {query.isLoading ? (
          <SkeletonRows label={t('admin4.unitEconomics.loadingUnitEconomics')} rows={3} />
        ) : query.error || !data ? (
          <ErrorState
            message={friendlyError(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : data.ordersCount === 0 ? (
          <EmptyArt
            kind="chart"
            title={t('admin4.unitEconomics.noOrdersInTheLast30')}
            sub={t('admin4.unitEconomics.emptyNote', { amount: formatINR(data.fixedAllocatedPaise) })}
          />
        ) : (
          <>
            <KpiGrid>
              <StatHero label={t('admin4.unitEconomics.revenueOrder')} value={data.perOrder ? formatINR(data.perOrder.revenuePaise) : '—'} tone="forest" />
              <StatHero label={t('admin4.unitEconomics.costOrder')} value={data.perOrder ? formatINR(data.perOrder.costPaise) : '—'} tone="mint" />
              <StatHero
                label={t('admin4.unitEconomics.contributionOrder')}
                value={data.perOrder ? formatINR(data.perOrder.contributionPaise) : '—'}
                tone={data.perOrder && data.perOrder.contributionPaise < 0 ? 'cream' : 'mint'}
                delta={data.perOrder && data.perOrder.revenuePaise > 0 ? Math.round((data.perOrder.contributionPaise / data.perOrder.revenuePaise) * 1000) / 10 : undefined}
                deltaLabel={t('admin6.unitEconomics.marginLabel')}
              />
              <StatHero label={t('admin4.unitEconomics.breakEvenOrdersMonth')} value={data.breakEvenOrdersPerMonth ?? t('admin4.unitEconomics.noBreakEven')} />
            </KpiGrid>
            <div className="text-base leading-relaxed text-sw-muted">
              {t('admin4.unitEconomics.summary', { orders: data.ordersCount, delivered: data.deliveredCount, gmv: formatINR(data.gmvPaise), revenue: formatINR(data.revenuePaise), cost: formatINR(data.totalCostPaise), wallet: formatINR(data.wallet.netPaise), entries: data.wallet.transactionsCount })}
            </div>
            <div className="divide-y divide-sw-hairline">
              {data.costLines.map((line) => (
                <BarRow
                  key={line.key}
                  label={(
                    <span>
                      <span className="font-bold text-sw-forest">{line.label}</span>
                      <span className="block text-sm font-medium text-sw-muted">{line.basis}</span>
                    </span>
                  )}
                  value={formatINR(line.paise)}
                  pct={Math.max(...data.costLines.map((l) => l.paise), 1) > 0
                    ? (line.paise / Math.max(...data.costLines.map((l) => l.paise), 1)) * 100
                    : 0}
                  tone="olive"
                />
              ))}
            </div>
          </>
        )}
        {data && data.excludedLines.length > 0 && (
          <div className="text-base font-medium text-sw-forest">
            {t('admin4.unitEconomics.excluded')} {data.excludedLines.join(' · ')}
          </div>
        )}
        {data && <div className="text-sm text-sw-muted">{data.assumptionSource}</div>}
      </div>
    </SectionCard>
    </div>
  )
}
