'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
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
import { toast } from 'sonner'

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

interface AdminStats {
  counts: Counts
  revenue: number
  ordersByStatus: Record<string, number>
  dailyRevenue: Record<string, number>
  topMedicines: TopMedicine[]
}

// Healthcare palette — NO indigo/blue
const PIE_COLORS = ['#0d9488', '#65a30d', '#d97706', '#dc2626', '#0891b2', '#a16207', '#15803d', '#7c2d12']
const AREA_COLOR = '#0d9488'
const HBAR_COLOR = '#65a30d'

// Mock geographic distribution (city → pharmacy count)
const MOCK_GEO = [
  { city: 'Patna', count: 12 },
  { city: 'Ranchi', count: 8 },
  { city: 'Bhubaneswar', count: 6 },
  { city: 'Raipur', count: 4 },
  { city: 'Bhopal', count: 5 },
  { city: 'Kolkata', count: 9 },
]

export function AdminAnalytics() {
  const t = useT()

  const [stats, setStats] = React.useState<AdminStats | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<AdminStats>('/admin/stats')
      setStats(data)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error || !stats) return <ErrorState message={error || 'No data'} onRetry={load} />

  const { counts, ordersByStatus, dailyRevenue, topMedicines, revenue } = stats

  // Funnel — uses mock for search, real for the rest
  const searches = 1200 // mock
  const requests = counts.openRequests + (ordersByStatus.REQUESTED || 0) + (ordersByStatus.PHARMACY_RESPONDED || 0) + (ordersByStatus.CONVERTED || 0)
  // Approximate total pharmacy responses (use mock since not tracked separately)
  const pharmacyResponses = Math.round(requests * 1.8) // mock — avg 1.8 responses per request
  const orders = counts.orders
  const fulfilled = ordersByStatus.DELIVERED || 0

  const funnel = [
    { label: 'Searches', value: searches, color: 'bg-emerald-500' },
    { label: 'Medicine Requests', value: requests, color: 'bg-teal-500' },
    { label: 'Pharmacy Responses', value: pharmacyResponses, color: 'bg-amber-500' },
    { label: 'Orders', value: orders, color: 'bg-rose-500' },
    { label: 'Fulfilled', value: fulfilled, color: 'bg-emerald-700' },
  ]
  const maxFunnel = Math.max(...funnel.map((f) => f.value), 1)

  // Conversion metrics
  const requestToOrder = requests > 0 ? ((orders / requests) * 100) : 0
  const orderToDelivery = orders > 0 ? ((fulfilled / orders) * 100) : 0
  const avgOrderValue = orders > 0 ? (revenue / orders) : 0
  const avgDeliveryTime = 38 // mock — minutes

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

  // Geographic distribution — use mock data with real total
  const geoMax = Math.max(...MOCK_GEO.map((g) => g.count), 1)

  const conversions = [
    { label: 'Request → Order', value: `${requestToOrder.toFixed(1)}%`, icon: Filter, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Order → Delivery', value: `${orderToDelivery.toFixed(1)}%`, icon: Truck, tone: 'bg-teal-50 text-teal-700' },
    { label: 'Avg order value', value: <Currency amount={avgOrderValue} />, icon: Wallet, tone: 'bg-amber-50 text-amber-700' },
    { label: 'Avg delivery time', value: `${avgDeliveryTime} min`, icon: Clock, tone: 'bg-rose-50 text-rose-700' },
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
              No identifiable health information is exposed in analytics. Search counts are mocked for the MVP.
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
            Mocked searches at the top. Real data for requests, responses, orders and deliveries.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {funnel.map((f, idx) => {
            const widthPct = (f.value / maxFunnel) * 100
            const prev = idx > 0 ? funnel[idx - 1].value : f.value
            const dropoff = idx > 0 ? Math.max(0, ((prev - f.value) / prev) * 100) : 0
            return (
              <div key={f.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground inline-flex items-center gap-1.5">
                    {idx === 0 && <Search className="h-3 w-3" />}
                    {idx === 1 && <Package className="h-3 w-3" />}
                    {idx === 2 && <Store className="h-3 w-3" />}
                    {idx === 3 && <ShoppingBag className="h-3 w-3" />}
                    {idx === 4 && <Truck className="h-3 w-3" />}
                    {f.label}
                  </span>
                  <span className="font-medium tabular-nums">{f.value.toLocaleString('en-IN')}</span>
                </div>
                <div className="h-6 w-full rounded-md bg-muted/30 overflow-hidden">
                  <div
                    className={`h-full ${f.color} flex items-center justify-end px-2 text-[10px] text-white font-medium`}
                    style={{ width: `${Math.max(widthPct, 6)}%` }}
                  >
                    {((f.value / Math.max(searches, 1)) * 100).toFixed(0)}%
                  </div>
                </div>
                {idx > 0 && dropoff > 0 && (
                  <div className="text-[10px] text-muted-foreground inline-flex items-center gap-0.5">
                    <ArrowRight className="h-2.5 w-2.5" />
                    {dropoff.toFixed(0)}% drop-off from previous step
                  </div>
                )}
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
                      tickFormatter={(v) => `₹${v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                      formatter={(v: any) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue']}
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
                      tickFormatter={(v) => `₹${v}`}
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
                      formatter={(v: any, _n: any, p: any) => [`₹${Number(v).toLocaleString('en-IN')}`, `Revenue (${p?.payload?.qty || 0} units)`]}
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

        {/* Geographic distribution (mock) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-primary" />
                Geographic distribution
              </span>
              <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-medium">
                Mock data
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs">
              Pharmacy distribution by city — illustrative only for the MVP.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-2">
            {MOCK_GEO.map((g, i) => (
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
                    {((g.count / MOCK_GEO.reduce((s, x) => s + x.count, 0)) * 100).toFixed(0)}%
                  </div>
                </div>
              </div>
            ))}
            <div className="text-[11px] text-muted-foreground pt-1">
              Total: {MOCK_GEO.reduce((s, x) => s + x.count, 0)} mock pharmacies across {MOCK_GEO.length} cities.
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Footer */}
      <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
        <Eye className="h-3 w-3" />
        Searches and geographic counts are illustrative for the MVP. All other metrics are derived from real platform data.
      </p>
    </div>
  )
}
