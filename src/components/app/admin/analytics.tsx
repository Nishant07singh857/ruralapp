'use client'

import dynamic from 'next/dynamic'

const AdminExperiments = dynamic(() => import('./experiments').then(m => m.AdminExperiments), { ssr: false })

// Perf: recharts lives only in ./charts, loaded lazily so the admin
// first paint (KPIs) never waits on the chart chunk. Same-height
// skeleton keeps layout stable (no CLS) while it streams in.
function ChartSkeleton({ heightClass }: { heightClass: string }) {
  return <div aria-hidden="true" className={`${heightClass} w-full animate-pulse rounded-card bg-gradient-to-br from-sw-sage via-sw-mint to-sw-sage motion-reduce:animate-none`} />
}
const RevenueAreaChart = dynamic(
  () => import('./charts').then(m => m.RevenueAreaChart),
  { ssr: false, loading: () => <ChartSkeleton heightClass="h-64" /> },
)
const TopMedicinesBarChart = dynamic(
  () => import('./charts').then(m => m.TopMedicinesBarChart),
  { ssr: false, loading: () => <ChartSkeleton heightClass="h-64" /> },
)
const OrdersByStatusPieChart = dynamic(
  () => import('./charts').then(m => m.OrdersByStatusPieChart),
  { ssr: false, loading: () => <ChartSkeleton heightClass="h-56" /> },
)

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useAdminStats } from '@/lib/query/hooks'
import { UnitEconomicsCard } from './unit-economics-card'
import { Button } from '@/components/ui/button'
import { PieLedgerLegend, AdminHero, HeroStat, BarRow, SkeletonRows, seriesDeltaPct, KpiGrid, capSlices, safeNum, safeArr, LoadMore } from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import {
  RefreshCw, Search, TrendingUp, Filter, Clock,
  Package, Truck, MapPin, Eye, ShoppingBag, ArrowRight, Pill, Wallet,
  Store,
} from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDayLabel, fmtNumber } from '@/components/app/common/format-date'

interface Counts {
  users: number
  patients: number
  doctors: number
  pharmacies: number
  medicines: number
  orders: number
  approvedPharmacies: number
  pendingPharmacies: number
  openRequests: number
  recentOrders: number
}

interface TopMedicine {
  name: string
  qty: number
  revenue: number
}

interface FunnelStep {
  key: string
  label: string
  value: number
  source: string
  conversionFromPrevPct: number | null
  conversionFromFirstPct: number | null
}

interface AdminStats {
  counts: Counts
  revenue: number
  ordersByStatus: Record<string, number>
  dailyRevenue: Record<string, number>
  topMedicines: TopMedicine[]
  funnel: { days: number; since: string; steps: FunnelStep[]; eventCounts: Record<string, number> }
  geo: { city: string; count: number }[]
  avgDeliveryMinutes: number | null
  avgDeliverySample: number
}

export function AdminAnalytics() {
  const t = useT()
  const [geoVisible, setGeoVisible] = React.useState(10)

  const statsQuery = useAdminStats<AdminStats>(30)
  const stats = statsQuery.data ?? null
  const loading = statsQuery.isLoading
  const error = statsQuery.error ? friendlyError(statsQuery.error) : null
  const load = React.useCallback(() => { void statsQuery.refetch() }, [statsQuery])

  if (loading) return (
    <div className="space-y-4 pb-6">
      <div aria-hidden className="h-60 animate-pulse rounded-sheet bg-sw-forest motion-reduce:animate-none" />
      <SkeletonRows label={t('common.loading')} rows={4} />
    </div>
  )
  if (error || !stats) return <ErrorState message={error || t('pat.noData')} onRetry={load} />

  const rawCounts: any = (stats as any).counts ?? {}
  const counts: Counts = {
    users: safeNum(rawCounts.users), patients: safeNum(rawCounts.patients), doctors: safeNum(rawCounts.doctors),
    pharmacies: safeNum(rawCounts.pharmacies), medicines: safeNum(rawCounts.medicines), orders: safeNum(rawCounts.orders),
    approvedPharmacies: safeNum(rawCounts.approvedPharmacies), pendingPharmacies: safeNum(rawCounts.pendingPharmacies),
    openRequests: safeNum(rawCounts.openRequests), recentOrders: safeNum(rawCounts.recentOrders),
  }
  const ordersByStatus = Object.fromEntries(Object.entries((stats as any).ordersByStatus ?? {}).map(([k, v]) => [k, safeNum(v)]))
  const dailyRevenue = Object.fromEntries(Object.entries((stats as any).dailyRevenue ?? {}).map(([k, v]) => [k, safeNum(v)]))
  const topMedicines = safeArr<any>((stats as any).topMedicines).filter(Boolean)
    .map((m) => ({ name: String(m.name ?? '—'), qty: safeNum(m.qty), revenue: safeNum(m.revenue) }))
  const revenue = safeNum((stats as any).revenue)
  const geo = safeArr<any>((stats as any).geo).filter(Boolean)
    .map((g) => ({ city: String(g.city ?? '—'), count: safeNum(g.count) }))
  const avgDeliveryMinutes = (stats as any).avgDeliveryMinutes == null ? null : safeNum((stats as any).avgDeliveryMinutes)
  const avgDeliverySample = safeNum((stats as any).avgDeliverySample)

  // Real funnel from GET /admin/stats (DomainEvent + entity counts in
  // the window). No estimated step: a step with no data shows 0 with
  // its source labelled, and the empty state below is honest.
  // Restrained Clevaro bars (showcase .bars): forest / olive / lime only.
  const funnel = safeArr<FunnelStep>((stats as any).funnel?.steps).filter(Boolean).map((f) => ({ ...f, value: safeNum(f.value), label: f.label || f.key || '—' }))
  const maxFunnel = Math.max(...funnel.map((f) => f.value), 1)
  const funnelHasData = funnel.some((f) => f.value > 0)
  const requests = funnel.find((f) => f.key === 'requests')?.value ?? 0
  const orders = funnel.find((f) => f.key === 'orders')?.value ?? 0
  const fulfilled = funnel.find((f) => f.key === 'delivered')?.value ?? 0

  // Conversion metrics
  const requestToOrder = requests > 0 ? ((orders / requests) * 100) : null
  const orderToDelivery = orders > 0 ? ((fulfilled / orders) * 100) : null
  const paidCount = funnel.find((f) => f.key === 'paid')?.value ?? 0
  const avgOrderValue = paidCount > 0 ? (revenue / paidCount) : null

  // Daily revenue chart
  const dailyData = Object.entries(dailyRevenue).map(([date, value]) => ({
    label: fmtDayLabel(date),
    date,
    revenue: value,
  }))

  // Pie chart
  const statusLabels: Record<string, string> = {
    REQUESTED: t('order.status.REQUESTED'),
    PHARMACY_RESPONDED: t('order.status.PHARMACY_RESPONDED'),
    PRESCRIPTION_VERIFICATION: t('order.status.PRESCRIPTION_VERIFICATION'),
    CONFIRMED: t('order.status.CONFIRMED'),
    PREPARING: t('order.status.PREPARING'),
    READY_FOR_PICKUP: t('order.status.READY_FOR_PICKUP'),
    OUT_FOR_DELIVERY: t('order.status.OUT_FOR_DELIVERY'),
    DELIVERED: t('order.status.DELIVERED'),
    CANCELLED: t('order.status.CANCELLED'),
    REJECTED: t('order.status.REJECTED'),
    FAILED: t('order.status.FAILED'),
    REFUNDED: t('order.payment.REFUNDED'),
    EXPIRED: t('req.status.EXPIRED'),
  }
  const pieData = capSlices(
    Object.entries(ordersByStatus)
      .filter(([, count]) => (count as number) > 0)
      .map(([status, count]) => ({
        name: statusLabels[status] || status.replace(/_/g, ' '),
        value: count as number,
        status,
      })),
    t('chart.other'),
  )

  // Top medicines horizontal bar data
  const topMedData = topMedicines.slice(0, 6).map((m) => ({
    name: m.name.length > 20 ? m.name.slice(0, 18) + '…' : m.name,
    revenue: m.revenue,
    qty: m.qty,
  }))

  // Geographic distribution — real pharmacy counts by city from the API.
  const geoMax = Math.max(...geo.map((g) => g.count), 1)
  const geoTotal = geo.reduce((sum, g) => sum + g.count, 0)

  const conversions = [
    { label: t('admin4.analytics.requestOrder'), value: requestToOrder == null || !Number.isFinite(requestToOrder) ? '—' : `${Math.min(requestToOrder, 999).toFixed(1)}%`, icon: Filter, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('admin4.analytics.orderDelivery'), value: orderToDelivery == null || !Number.isFinite(orderToDelivery) ? '—' : `${Math.min(orderToDelivery, 999).toFixed(1)}%`, icon: Truck, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('pro3.pharm.avgOrderValue'), value: avgOrderValue == null ? '—' : <Currency amount={avgOrderValue} />, icon: Wallet, tone: 'bg-sw-mint text-sw-forest' },
    { label: avgDeliverySample > 0 ? t('admin4.analytics.avgDeliverySample', { n: avgDeliverySample }) : t('admin4.analytics.avgDelivery'), value: avgDeliveryMinutes == null || avgDeliveryMinutes <= 0 ? '—' : t('admin4.analytics.minutes', { n: avgDeliveryMinutes }), icon: Clock, tone: 'bg-sw-sage text-sw-forest' },
  ]

  const revenueSeries = dailyData.map((d) => d.revenue)
  const revenueDelta = seriesDeltaPct(revenueSeries)

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      <AdminHero
        eyebrow={t('admin4.analytics.eyebrow')}
        title={t('admin.analytics')}
        sub={t('admin4.analytics.conversionFunnelRevenueTrendsAndGeographic')}
        value={<Currency amount={revenue} />}
        valueLabel={revenueDelta != null ? `${t('admin4.dashboard.totalFromSuccessfulPayments')} · ${revenueDelta >= 0 ? '▲' : '▼'} ${Math.abs(revenueDelta)}% ${t('admin6.dashboard.vsFirstHalf')}` : t('admin4.dashboard.totalFromSuccessfulPayments')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading || statsQuery.isFetching} aria-busy={loading || statsQuery.isFetching || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading || statsQuery.isFetching ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('admin4.analytics.queueLabel')} value={counts.openRequests} />
          <HeroStat label={t('admin4.dashboard.totalOrders')} value={counts.orders} sub={t('admin6.dashboard.ordersRecent', { n: counts.recentOrders })} />
          <HeroStat label={t('admin.pharmacies')} value={counts.pharmacies} sub={t('admin4.dashboard.approvedPending', { approved: counts.approvedPharmacies, pending: counts.pendingPharmacies })} />
          <HeroStat
            label={avgDeliverySample > 0 ? t('admin4.analytics.avgDeliverySample', { n: avgDeliverySample }) : t('admin4.analytics.avgDelivery')}
            value={avgDeliveryMinutes == null || avgDeliveryMinutes <= 0 ? '—' : t('admin4.analytics.minutes', { n: avgDeliveryMinutes })}
          />
        </div>
      </AdminHero>

      {/* Conversion funnel — ledger bars with step conversion */}
      <SectionCard eyebrow={t('admin6.analytics.funnelEyebrow')} title={t('admin4.analytics.discoveryFulfilmentFunnel')}>
        <p className="-mt-1 mb-2 text-base text-sw-muted">{t('admin4.analytics.funnelNote', { days: safeNum((stats as any).funnel?.days, 30) })}</p>
        {!funnelHasData ? (
          <EmptyArt kind="chart" title={t('admin4.analytics.noFunnelActivityYet')} sub={t('admin4.analytics.requestsResponsesOrdersAndPaymentsWill')} />
        ) : (
          <div className="divide-y divide-sw-hairline">
            {funnel.map((f, idx) => {
              const icons = [Search, Package, Store, ShoppingBag, Wallet, Truck]
              const Icon = icons[idx % icons.length]
              return (
                <BarRow
                  key={f.label}
                  label={(
                    <span className="inline-flex items-center gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="font-bold text-sw-forest">{f.label}</span>
                      {f.conversionFromFirstPct != null && (
                        <span className="rounded-full bg-sw-sage px-2 py-0.5 text-sm font-bold tabular-nums text-sw-forest">
                          {f.conversionFromFirstPct.toFixed(0)}%
                        </span>
                      )}
                    </span>
                  )}
                  value={fmtNumber(f.value)}
                  pct={(f.value / maxFunnel) * 100}
                  tone={idx === 0 ? 'forest' : idx === funnel.length - 1 ? 'lime' : 'olive'}
                  sub={[
                    idx > 0 && f.conversionFromPrevPct != null
                      ? t('admin4.analytics.ofPrevStep', { pct: f.conversionFromPrevPct.toFixed(1) })
                      : null,
                    t('admin4.analytics.sourceLabel'),
                  ].filter(Boolean).join(' · ')}
                />
              )
            })}
          </div>
        )}
      </SectionCard>

      {/* Conversion metrics */}
      <KpiGrid>
        {conversions.map((c, i) => (
          <StatHero
            key={c.label}
            label={c.label}
            value={c.value}
            icon={<c.icon aria-hidden />}
            tone={i === 0 ? 'forest' : i === 2 ? 'mint' : 'cream'}
          />
        ))}
      </KpiGrid>

      <UnitEconomicsCard />

      {/* Charts row 1: revenue trend + top medicines */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <SectionCard eyebrow={t('admin.revenue')} title={t('admin4.analytics.revenueTrendLast7Days')}>
            <p className="-mt-1 mb-3 text-base text-sw-muted">{t('admin4.analytics.dailySuccessfulPaymentTotals')}</p>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyArt kind="chart" title={t('admin4.analytics.noRevenueInLast7Days')} />
            ) : (
              <RevenueAreaChart
                data={dailyData}
                ariaLabel={t('admin4.analytics.areaChartOfDailyRevenueFor')}
                revenueLabel={t('admin4.dashboard.revenue')}
              />
            )}
          </SectionCard>
        </div>
        <div className="lg:col-span-2">
          <SectionCard eyebrow={t('admin4.analytics.topMedicinesByRevenue')} title={topMedicines[0] ? t('admin6.dashboard.topSeller', { name: topMedicines[0].name }) : t('admin.medicines')}>
            <p className="-mt-1 mb-3 text-base text-sw-muted">{t('admin4.analytics.horizontalBarTop6FromAll')}</p>
            {topMedData.length === 0 ? (
              <EmptyArt kind="box" title={t('admin4.analytics.noMedicinesSoldYet')} />
            ) : (
              <>
              <p className="pb-2 text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">
                {topMedData.length} / {topMedicines.length}
              </p>
              <TopMedicinesBarChart
                data={topMedData}
                ariaLabel={t('admin4.analytics.horizontalBarChartOfTopMedicines')}
                revenueUnitsLabel={(qty) => t('admin4.analytics.revenueUnits', { n: qty })}
              />
              </>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Charts row 2: orders by status + geographic distribution */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow={t('admin4.analytics.ordersByStatus')} title={t('admin4.dashboard.deliveredOfTotal', { delivered: ordersByStatus.DELIVERED || 0, total: counts.orders })}>
          <p className="-mt-1 mb-2 text-base text-sw-muted">{t('admin4.analytics.distributionAcrossAllOrderStatuses')}</p>
          {pieData.length === 0 ? (
            <EmptyArt kind="box" title={t('order.empty')} />
          ) : (
            <>
              <OrdersByStatusPieChart
                data={pieData}
                ariaLabel={t('admin4.analytics.pieChartOfOrdersByStatus')}
                centerLabel={t('admin4.dashboard.totalOrders')}
              />
              <PieLedgerLegend data={pieData} />
            </>
          )}
        </SectionCard>

        <SectionCard
          eyebrow={t('admin6.analytics.geoEyebrow')}
          title={`${t('admin.pharmacies')} · ${t('admin4.analytics.geographicDistribution')}`}
          action={<span className="rounded-full bg-sw-mint px-3 py-1 text-sm font-bold text-sw-forest">{t('admin4.analytics.realData')}</span>}
        >
          <p className="-mt-1 mb-2 text-base text-sw-muted">{t('admin4.analytics.pharmacyDistributionByCityCountedFrom')}</p>
          {geo.length === 0 ? (
            <EmptyArt kind="box" title={t('admin4.pharmacies.noneYet')} />
          ) : (
            <>
              <div className="divide-y divide-sw-hairline">
                {geo.slice(0, geoVisible).map((g, i) => (
                  <BarRow
                    key={g.city}
                    label={(
                      <span className="inline-flex items-center gap-2">
                        <MapPin className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                        <span className="font-bold text-sw-forest">{g.city}</span>
                      </span>
                    )}
                    value={t('admin4.analytics.pharmacyCount', { n: g.count })}
                    pct={(g.count / geoMax) * 100}
                    tone={i === 0 ? 'forest' : 'olive'}
                    sub={geoTotal > 0 ? t('admin6.analytics.shareOfPharmacies', { pct: Math.round((g.count / geoTotal) * 100) }) : undefined}
                  />
                ))}
              </div>
              <p className="pt-2 text-sm font-medium text-sw-muted">
                {t('admin4.analytics.geoTotal', { total: geoTotal, cities: geo.length })}
              </p>
              <LoadMore shown={Math.min(geoVisible, geo.length)} total={geo.length}
                label={t('common.viewAll')} onMore={() => setGeoVisible((v) => v + 10)} />
            </>
          )}
        </SectionCard>
      </div>

      <p className="flex items-center gap-1.5 pt-1 text-sm font-medium text-sw-muted">
        <Eye className="size-4 shrink-0" aria-hidden="true" />{t('admin4.analytics.allMetricsAreDerivedFromReal')}
      </p>
      <AdminExperiments />
    </div>
  )
}
