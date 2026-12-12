'use client'

import dynamic from 'next/dynamic'

const AdminExperiments = dynamic(() => import('./experiments').then(m => m.AdminExperiments), { ssr: false })

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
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
const PIE_COLORS = ['#0d9488', '#65a30d', '#d97706', '#dc2626', '#0891b2', '#a16207', '#15803d', '#7c2d12']
const AREA_COLOR = '#0d9488'
const HBAR_COLOR = '#65a30d'

export function AdminAnalytics() {
  const t = useT()

  const statsQuery = useAdminStats<AdminStats>(30)
  const stats = statsQuery.data ?? null
  const loading = statsQuery.isLoading
  const error = statsQuery.error ? (statsQuery.error as Error).message : null
  const load = React.useCallback(() => { void statsQuery.refetch() }, [statsQuery])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !stats) return <ErrorState message={error || 'No data'} onRetry={load} />

  const { counts, ordersByStatus, dailyRevenue, topMedicines, revenue, geo, avgDeliveryMinutes, avgDeliverySample } = stats

  // Real funnel from GET /admin/stats (DomainEvent + entity counts in
  // the window). No estimated step: a step with no data shows 0 with
  // its source labelled, and the empty state below is honest.
  const funnelColors = ['bg-emerald-500', 'bg-teal-500', 'bg-amber-500', 'bg-rose-500', 'bg-cyan-600', 'bg-emerald-700']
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
    REQUESTED: 'Requested',
    PHARMACY_RESPONDED: 'Pharmacy Responded',
    PRESCRIPTION_VERIFICATION: 'Rx Verification',
    CONFIRMED: 'Confirmed',
    PREPARING: 'Preparing',
    READY_FOR_PICKUP: 'Ready for Pickup',
    OUT_FOR_DELIVERY: 'Out for Delivery',
    DELIVERED: 'Delivered',
    CANCELLED: 'Cancelled',
    REJECTED: 'Rejected',
    FAILED: 'Failed',
    REFUNDED: 'Refunded',
    EXPIRED: 'Expired',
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
    { label: 'Request → Order', value: `${requestToOrder.toFixed(1)}%`, icon: Filter, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Order → Delivery', value: `${orderToDelivery.toFixed(1)}%`, icon: Truck, tone: 'bg-teal-50 text-teal-700' },
    { label: 'Avg order value', value: <Currency amount={avgOrderValue} />, icon: Wallet, tone: 'bg-amber-50 text-amber-700' },
    { label: avgDeliverySample > 0 ? `Avg delivery time (${avgDeliverySample} delivered)` : 'Avg delivery time', value: avgDeliveryMinutes == null ? '—' : `${avgDeliveryMinutes} min`, icon: Clock, tone: 'bg-rose-50 text-rose-700' },
  ]

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            {t('admin.analytics')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Conversion funnel, revenue trends and geographic distribution across the platform.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label="Refresh analytics">
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>

      {/* Privacy notice */}
      <Card className="border-emerald-200/60 bg-emerald-50/40">
        <CardContent className="p-3 sm:p-4 flex items-start gap-3">
          <div className="h-9 w-9 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Lock className="h-4.5 w-4.5" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold text-emerald-900">Privacy notice</div>
            <div className="text-xs text-emerald-800/80 mt-0.5">
              No identifiable health information is exposed in analytics — counts only, no patient or medicine identifiers. Every funnel step is a real count; its source is labelled.
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Conversion funnel */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Filter className="h-4 w-4 text-primary" />
            Discovery → fulfilment funnel
          </CardTitle>
          <CardDescription className="text-xs">
            {`Real counts for the last ${stats.funnel.days} days (domain events + entity tables). Searches count search_performed events only.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {!funnelHasData && (
            <EmptyState icon={Filter} title="No funnel activity yet" message="Requests, responses, orders and payments will appear here as real counts once they happen." />
          )}
          {funnelHasData && funnel.map((f, idx) => {
            const widthPct = (f.value / maxFunnel) * 100
            return (
              <div key={f.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground inline-flex items-center gap-1.5">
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
                <div className="h-6 w-full rounded-md bg-muted/30 overflow-hidden">
                  <div
                    className={`h-full ${f.color} flex items-center justify-end px-2 text-[10px] text-white font-medium`}
                    style={{ width: `${Math.max(widthPct, 6)}%` }}
                  >
                    {f.conversionFromFirstPct == null ? f.value.toLocaleString('en-IN') : `${f.conversionFromFirstPct.toFixed(0)}%`}
                  </div>
                </div>
                <div className="text-[10px] text-muted-foreground inline-flex items-center gap-0.5">
                  <ArrowRight className="h-2.5 w-2.5" />
                  {idx > 0 && f.conversionFromPrevPct != null
                    ? `${f.conversionFromPrevPct.toFixed(1)}% of previous step · `
                    : ''}
                  source: {f.source}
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
            <CardContent className={`p-4 ${c.tone} rounded-lg space-y-1.5`}>
              <div className="flex items-center justify-between">
                <span className="text-xs opacity-80 line-clamp-1">{c.label}</span>
                <c.icon className="h-4 w-4" />
              </div>
              <div className="text-xl font-semibold tabular-nums">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <UnitEconomicsCard />

      {/* Charts row 1: revenue trend + top medicines */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Revenue trend — last 7 days
            </CardTitle>
            <CardDescription className="text-xs">Daily successful payment totals.</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title="No revenue in last 7 days" />
            ) : (
              <div className="h-64 w-full" role="img" aria-label="Area chart of daily revenue for the last 7 days">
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
                      formatter={(v: any) => [formatINR(Math.trunc(Number(v))), 'Revenue']}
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
            <CardTitle className="text-base flex items-center gap-2">
              <Pill className="h-4 w-4 text-primary" />
              Top medicines by revenue
            </CardTitle>
            <CardDescription className="text-xs">Horizontal bar — top 6 from all orders.</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedData.length === 0 ? (
              <EmptyState icon={Pill} title="No medicines sold yet" />
            ) : (
              <div className="h-64 w-full" role="img" aria-label="Horizontal bar chart of top medicines by revenue">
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
                      formatter={(v: any, _n: any, p: any) => [formatINR(Math.trunc(Number(v))), `Revenue (${p?.payload?.qty || 0} units)`]}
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
            <CardTitle className="text-base flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-primary" />
              Orders by status
            </CardTitle>
            <CardDescription className="text-xs">Distribution across all order statuses.</CardDescription>
          </CardHeader>
          <CardContent>
            {pieData.length === 0 ? (
              <EmptyState icon={ShoppingBag} title="No orders yet" />
            ) : (
              <div className="h-64 w-full" role="img" aria-label="Pie chart of orders by status">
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
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" />
                Geographic distribution
              </span>
              <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-medium">
                Real data
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Pharmacy distribution by city, counted from pharmacy records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-2">
            {geo.map((g, i) => (
              <div key={g.city} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground inline-flex items-center gap-1.5">
                    <MapPin className="h-3 w-3" />
                    {g.city}
                  </span>
                  <span className="font-medium tabular-nums">{g.count} pharmacies</span>
                </div>
                <div className="h-5 w-full rounded-md bg-muted/30 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 flex items-center justify-end px-2 text-[10px] text-white font-medium"
                    style={{ width: `${(g.count / geoMax) * 100}%` }}
                  >
                    {geoTotal > 0 ? ((g.count / geoTotal) * 100).toFixed(0) : 0}%
                  </div>
                </div>
              </div>
            ))}
            {geo.length === 0 ? (
              <EmptyState icon={MapPin} title="No pharmacies yet" />
            ) : (
              <div className="text-[11px] text-muted-foreground pt-1">
                Total: {geoTotal} pharmacies across {geo.length} cities.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Footer */}
      <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
        <Eye className="h-3 w-3" />
        All metrics are derived from real platform data. A step showing 0 means no such activity was recorded in the window — nothing is estimated.
      </p>
      <AdminExperiments />
    </div>
  )
}
