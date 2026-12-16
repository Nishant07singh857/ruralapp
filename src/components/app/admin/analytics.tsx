'use client'

import dynamic from 'next/dynamic'

const AdminExperiments = dynamic(() => import('./experiments').then(m => m.AdminExperiments), { ssr: false })

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { useAdminStats } from '@/lib/query/hooks'
import { UnitEconomicsCard } from './unit-economics-card'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip,
  ResponsiveContainer, CartesianGrid, Legend,
} from 'recharts'
import {
  Activity, RefreshCw, Search, TrendingUp, Filter, Clock,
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

// Healthcare palette — NO indigo/blue
const PIE_COLORS = ['var(--sw-forest)', 'var(--sw-olive)', 'var(--sw-lime)', 'var(--sw-muted)', 'var(--sw-forest-deep)', 'var(--sw-sage)']
const AREA_COLOR = 'var(--sw-olive)'
const HBAR_COLOR = 'var(--sw-forest)'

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
  const funnelColors = ['bg-sw-mint', 'bg-sw-sage', 'bg-sw-lime', 'bg-destructive/10', 'bg-sw-mint', 'bg-sw-sage']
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
    { label: t('admin4.analytics.requestOrder'), value: `${requestToOrder.toFixed(1)}%`, icon: Filter, tone: 'bg-sw-mint text-sw-olive' },
    { label: t('admin4.analytics.orderDelivery'), value: `${orderToDelivery.toFixed(1)}%`, icon: Truck, tone: 'bg-sw-mint text-sw-olive' },
    { label: t('pro3.pharm.avgOrderValue'), value: <Currency amount={avgOrderValue} />, icon: Wallet, tone: 'bg-sw-mint text-sw-olive' },
    { label: avgDeliverySample > 0 ? t('admin4.analytics.avgDeliverySample', { n: avgDeliverySample }) : t('admin4.analytics.avgDelivery'), value: avgDeliveryMinutes == null ? '—' : t('admin4.analytics.minutes', { n: avgDeliveryMinutes }), icon: Clock, tone: 'bg-destructive/10 text-destructive' },
  ]

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div>
          <Eyebrow>{t('admin4.analytics.eyebrow')}</Eyebrow>
          <h1 className="mt-2 flex flex-wrap items-center gap-3 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            <Activity className="h-5 w-5 text-sw-olive" />
            {t('admin.analytics')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.analytics.conversionFunnelRevenueTrendsAndGeographic')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-5xl font-medium tabular-nums tracking-tight text-sw-forest">{counts.openRequests}</span><span className="text-lg text-sw-muted">{t('admin4.analytics.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Privacy notice */}
      <Card className="border-sw-hairline bg-sw-mint">
        <CardContent className="p-3 sm:p-4 flex items-start gap-3">
          <div className="h-11 w-11 rounded-full bg-sw-mint text-sw-olive flex items-center justify-center shrink-0">
            <Lock className="h-4.5 w-4.5" />
          </div>
          <div className="flex-1">
            <div className="text-base font-semibold text-sw-olive">{t('admin4.analytics.privacyNotice')}</div>
            <div className="text-[13px] text-sw-olive mt-0.5">{t('admin4.analytics.noIdentifiableHealthInformationIsExposed')}</div>
          </div>
        </CardContent>
      </Card>

      {/* Conversion funnel */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
            <Filter className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.discoveryFulfilmentFunnel')}</CardTitle>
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
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-sw-muted inline-flex items-center gap-1.5">
                    {idx === 0 && <Search className="h-3 w-3" />}
                    {idx === 1 && <Package className="h-3 w-3" />}
                    {idx === 2 && <Store className="h-3 w-3" />}
                    {idx === 3 && <ShoppingBag className="h-3 w-3" />}
                    {idx === 4 && <Wallet className="h-3 w-3" />}
                    {idx === 5 && <Truck className="h-3 w-3" />}
                    {f.label}
                  </span>
                  <span className="font-medium tabular-nums">{f.value.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-6 w-full rounded-[1.25rem] bg-sw-sage overflow-hidden">
                  <div
                    className={`h-full ${f.color} flex items-center justify-end px-2 text-[13px] text-sw-forest font-semibold`}
                    style={{ width: `${Math.max(widthPct, 6)}%` }}
                  >
                    {f.conversionFromFirstPct == null ? f.value.toLocaleString('en-IN') : `${f.conversionFromFirstPct.toFixed(0)}%`}
                  </div>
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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {conversions.map((c, i) => (
          <Card key={i}>
            <CardContent className={`p-4 ${c.tone} rounded-[1.25rem] space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="text-[13px] opacity-80 line-clamp-1">{c.label}</span>
                <c.icon className="h-4 w-4" />
              </div>
              <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <UnitEconomicsCard />

      {/* Charts row 1: revenue trend + top medicines */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.revenueTrendLast7Days')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.dailySuccessfulPaymentTotals')}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title={t('admin4.analytics.noRevenueInLast7Days')} />
            ) : (
              <div className="h-64 w-full" role="img" aria-label={t('admin4.analytics.areaChartOfDailyRevenueFor')}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={AREA_COLOR} stopOpacity={0.5} />
                        <stop offset="95%" stopColor={AREA_COLOR} stopOpacity={0.05} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.4} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                      tickFormatter={(v) => formatINR(Math.trunc(Number(v)))}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                      formatter={(v: any) => [formatINR(Math.trunc(Number(v))), t('admin4.dashboard.revenue')]}
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke={AREA_COLOR}
                      strokeWidth={2}
                      fill="url(#revArea)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <Pill className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.topMedicinesByRevenue')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.horizontalBarTop6FromAll')}</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedData.length === 0 ? (
              <EmptyState icon={Pill} title={t('admin4.analytics.noMedicinesSoldYet')} />
            ) : (
              <div className="h-64 w-full" role="img" aria-label={t('admin4.analytics.horizontalBarChartOfTopMedicines')}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topMedData}
                    layout="vertical"
                    margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.4} horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                      tickFormatter={(v) => formatINR(Math.trunc(Number(v)))}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                      width={120}
                    />
                    <Tooltip
                      cursor={{ fill: 'hsl(var(--muted))', opacity: 0.3 }}
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                      formatter={(v: any, _n: any, p: any) => [formatINR(Math.trunc(Number(v))), t('admin4.analytics.revenueUnits', { n: p?.payload?.qty || 0 })]}
                    />
                    <Bar dataKey="revenue" fill={HBAR_COLOR} radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Charts row 2: orders by status + geographic distribution */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.ordersByStatus')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.distributionAcrossAllOrderStatuses')}</CardDescription>
          </CardHeader>
          <CardContent>
            {pieData.length === 0 ? (
              <EmptyState icon={ShoppingBag} title={t('order.empty')} />
            ) : (
              <div className="h-64 w-full" role="img" aria-label={t('admin4.analytics.pieChartOfOrdersByStatus')}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      innerRadius={36}
                      paddingAngle={2}
                    >
                      {pieData.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} iconSize={8} iconType="circle" />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Geographic distribution (real pharmacy counts by city) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.geographicDistribution')}</span>
              <Badge variant="outline" className="bg-sw-mint text-sw-olive border-sw-hairline text-[13px] font-medium">{t('admin4.analytics.realData')}</Badge>
            </CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.analytics.pharmacyDistributionByCityCountedFrom')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-2">
            {geo.map((g, i) => (
              <div key={g.city} className="space-y-1">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-sw-muted inline-flex items-center gap-1.5">
                    <MapPin className="h-3 w-3" />
                    {g.city}
                  </span>
                  <span className="font-medium tabular-nums">{t('admin4.analytics.pharmacyCount', { n: g.count })}</span>
                </div>
                <div className="h-5 w-full rounded-[1.25rem] bg-sw-sage overflow-hidden">
                  <div
                    className="h-full bg-sw-forest flex items-center justify-end px-2 text-[13px] text-sw-forest font-semibold"
                    style={{ width: `${(g.count / geoMax) * 100}%` }}
                  >
                    {geoTotal > 0 ? ((g.count / geoTotal) * 100).toFixed(0) : 0}%
                  </div>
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
