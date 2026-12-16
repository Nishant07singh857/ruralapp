'use client'

import dynamic from 'next/dynamic'

const AdminExperiments = dynamic(() => import('./experiments').then(m => m.AdminExperiments), { ssr: false })

// Perf: recharts lives only in ./charts, loaded lazily so the admin
// first paint (KPIs) never waits on the chart chunk. Same-height
// skeleton keeps layout stable (no CLS) while it streams in.
function ChartSkeleton({ heightClass }: { heightClass: string }) {
  return <div aria-hidden="true" className={`${heightClass} w-full animate-pulse rounded-[1.25rem] bg-sw-sage motion-reduce:animate-none`} />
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
import { Eyebrow } from '@/components/design/eyebrow'
import { useAdminStats } from '@/lib/query/hooks'
import { UnitEconomicsCard } from './unit-economics-card'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PieLedgerLegend } from './shared'
import {
  RefreshCw, Search, TrendingUp, Filter, Clock,
  Package, Truck, MapPin, Lock, Eye, ShoppingBag, ArrowRight, Pill, Wallet,
  Store,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'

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

  const statsQuery = useAdminStats<AdminStats>(30)
  const stats = statsQuery.data ?? null
  const loading = statsQuery.isLoading
  const error = statsQuery.error ? (statsQuery.error as Error).message : null
  const load = React.useCallback(() => { void statsQuery.refetch() }, [statsQuery])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !stats) return <ErrorState message={error || t('pat.noData')} onRetry={load} />

  const { counts, ordersByStatus, dailyRevenue, topMedicines, revenue, geo, avgDeliveryMinutes, avgDeliverySample } = stats

  // Real funnel from GET /admin/stats (DomainEvent + entity counts in
  // the window). No estimated step: a step with no data shows 0 with
  // its source labelled, and the empty state below is honest.
  // Restrained Clevaro bars (showcase .bars): forest / olive / lime only.
  const funnelColors = [
    'bg-sw-forest', 'bg-sw-olive', 'bg-sw-lime',
    'bg-sw-olive/60', 'bg-sw-forest/50', 'bg-sw-olive',
  ]
  const funnel = stats.funnel.steps.map((step, i) => ({ ...step, color: funnelColors[i % funnelColors.length] }))
  const maxFunnel = Math.max(...funnel.map((f) => f.value), 1)
  const funnelHasData = funnel.some((f) => f.value > 0)
  const requests = funnel.find((f) => f.key === 'requests')?.value ?? 0
  const orders = funnel.find((f) => f.key === 'orders')?.value ?? 0
  const fulfilled = funnel.find((f) => f.key === 'delivered')?.value ?? 0

  // Conversion metrics
  const requestToOrder = requests > 0 ? ((orders / requests) * 100) : 0
  const orderToDelivery = orders > 0 ? ((fulfilled / orders) * 100) : 0
  const avgOrderValue = counts.orders > 0 ? (revenue / counts.orders) : 0

  // Daily revenue chart
  const dailyData = Object.entries(dailyRevenue).map(([date, value]) => ({
    label: new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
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
  const pieData = Object.entries(ordersByStatus).map(([status, count]) => ({
    name: statusLabels[status] || status.replace(/_/g, ' '),
    value: count as number,
    status,
  }))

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
    { label: t('admin4.analytics.requestOrder'), value: `${requestToOrder.toFixed(1)}%`, icon: Filter, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('admin4.analytics.orderDelivery'), value: `${orderToDelivery.toFixed(1)}%`, icon: Truck, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('pro3.pharm.avgOrderValue'), value: <Currency amount={avgOrderValue} />, icon: Wallet, tone: 'bg-sw-mint text-sw-forest' },
    { label: avgDeliverySample > 0 ? t('admin4.analytics.avgDeliverySample', { n: avgDeliverySample }) : t('admin4.analytics.avgDelivery'), value: avgDeliveryMinutes == null ? '—' : t('admin4.analytics.minutes', { n: avgDeliveryMinutes }), icon: Clock, tone: 'bg-sw-sage text-sw-forest' },
  ]

  return (
    <div className="space-y-6 pb-8 text-sw-ink sm:space-y-8">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[1.75rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.analytics.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[34px] font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-4xl">
            {t('admin.analytics')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.analytics.conversionFunnelRevenueTrendsAndGeographic')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-bold tabular-nums tracking-tight text-sw-forest">{counts.openRequests}</span><span className="text-lg text-sw-muted">{t('admin4.analytics.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Privacy notice */}
      <Card className="border-sw-hairline bg-sw-mint">
        <CardContent className="flex items-start gap-3">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
            <Lock className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-base font-bold text-sw-forest">{t('admin4.analytics.privacyNotice')}</div>
            <div className="mt-0.5 text-base text-sw-muted">{t('admin4.analytics.noIdentifiableHealthInformationIsExposed')}</div>
          </div>
        </CardContent>
      </Card>

      {/* Conversion funnel */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
            <Filter className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.discoveryFulfilmentFunnel')}</CardTitle>
          <CardDescription className="text-base text-sw-muted">
            {t('admin4.analytics.funnelNote', { days: stats.funnel.days })}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {!funnelHasData && (
            <EmptyState icon={Filter} title={t('admin4.analytics.noFunnelActivityYet')} message={t('admin4.analytics.requestsResponsesOrdersAndPaymentsWill')} />
          )}
          {funnelHasData && funnel.map((f, idx) => {
            const widthPct = (f.value / maxFunnel) * 100
            return (
              <div key={f.label} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-base">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-sw-ink">
                    {idx === 0 && <Search className="h-3 w-3" />}
                    {idx === 1 && <Package className="h-3 w-3" />}
                    {idx === 2 && <Store className="h-3 w-3" />}
                    {idx === 3 && <ShoppingBag className="h-3 w-3" />}
                    {idx === 4 && <Wallet className="h-3 w-3" />}
                    {idx === 5 && <Truck className="h-3 w-3" />}
                    {f.label}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <span className="text-xl font-bold text-sw-forest">{f.value.toLocaleString('en-IN')}</span>
                    {f.conversionFromFirstPct != null && (
                      <span className="ms-2 text-[13px] font-medium text-sw-muted">{f.conversionFromFirstPct.toFixed(0)}%</span>
                    )}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-sw-mint" aria-hidden="true">
                  <div
                    className={`h-full rounded-full ${f.color}`}
                    style={{ width: `${Math.max(widthPct, 4)}%` }}
                  />
                </div>
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-0.5">
                  <ArrowRight className="h-2.5 w-2.5" />
                  {idx > 0 && f.conversionFromPrevPct != null
                    ? t('admin4.analytics.ofPrevStep', { pct: f.conversionFromPrevPct.toFixed(1) })
                    : ''}
                  {t('admin4.analytics.sourceLabel')} {f.source}
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      {/* Conversion metrics */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-sw-hairline py-5 sm:grid-cols-4">
        {conversions.map((c, i) => (
          <div key={i} className="min-w-0">
              <div className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{c.label}</div>
              <div className="mt-1 break-words text-3xl font-bold tracking-tight tabular-nums text-sw-forest">{c.value}</div>
            </div>
        ))}
      </div>

      <UnitEconomicsCard />

      {/* Charts row 1: revenue trend + top medicines */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <TrendingUp className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.revenueTrendLast7Days')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.dailySuccessfulPaymentTotals')}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title={t('admin4.analytics.noRevenueInLast7Days')} />
            ) : (
              <RevenueAreaChart
                data={dailyData}
                ariaLabel={t('admin4.analytics.areaChartOfDailyRevenueFor')}
                revenueLabel={t('admin4.dashboard.revenue')}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.topMedicinesByRevenue')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.horizontalBarTop6FromAll')}</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedData.length === 0 ? (
              <EmptyState icon={Pill} title={t('admin4.analytics.noMedicinesSoldYet')} />
            ) : (
              <TopMedicinesBarChart
                data={topMedData}
                ariaLabel={t('admin4.analytics.horizontalBarChartOfTopMedicines')}
                revenueUnitsLabel={(qty) => t('admin4.analytics.revenueUnits', { n: qty })}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts row 2: orders by status + geographic distribution */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <ShoppingBag className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.ordersByStatus')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.distributionAcrossAllOrderStatuses')}</CardDescription>
          </CardHeader>
          <CardContent>
            {pieData.length === 0 ? (
              <EmptyState icon={ShoppingBag} title={t('order.empty')} />
            ) : (
              <>
                <OrdersByStatusPieChart
                  data={pieData}
                  ariaLabel={t('admin4.analytics.pieChartOfOrdersByStatus')}
                />
                <PieLedgerLegend data={pieData} />
              </>
            )}
          </CardContent>
        </Card>

        {/* Geographic distribution (real pharmacy counts by city) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <MapPin className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.geographicDistribution')}</span>
              <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline text-[13px] font-medium">{t('admin4.analytics.realData')}</Badge>
            </CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.pharmacyDistributionByCityCountedFrom')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-2">
            {geo.map((g, i) => (
              <div key={g.city} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-base">
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-sw-ink">
                    <MapPin className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />
                    <span className="break-words">{g.city}</span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <span className="font-bold text-sw-forest">{t('admin4.analytics.pharmacyCount', { n: g.count })}</span>
                    <span className="ms-2 text-[13px] font-medium text-sw-muted">
                      {geoTotal > 0 ? ((g.count / geoTotal) * 100).toFixed(0) : 0}%
                    </span>
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-sw-sage" aria-hidden="true">
                  <div
                    className="h-full rounded-full bg-sw-olive"
                    style={{ width: `${Math.max((g.count / geoMax) * 100, 3)}%` }}
                  />
                </div>
              </div>
            ))}
            {geo.length === 0 ? (
              <EmptyState icon={MapPin} title={t('admin4.pharmacies.noneYet')} />
            ) : (
              <div className="text-[13px] text-sw-muted pt-1">
                {t('admin4.analytics.geoTotal', { total: geoTotal, cities: geo.length })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Footer */}
      <p className="text-[13px] text-sw-muted flex items-center gap-1 pt-1">
        <Eye className="h-3 w-3" />{t('admin4.analytics.allMetricsAreDerivedFromReal')}</p>
      <AdminExperiments />
    </div>
  )
}
