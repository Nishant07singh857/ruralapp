'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend,
} from 'recharts'
import {
  Users, HeartPulse, Stethoscope, Store, Pill, ShoppingBag, Wallet, Activity,
  RefreshCw, ChevronRight, ShieldCheck, AlertTriangle, Clock, TrendingUp,
  PackageOpen, Inbox,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency, Freshness,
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
const BAR_COLOR = '#0d9488' // teal-600

export function AdminDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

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

  const { counts, revenue, ordersByStatus, dailyRevenue, topMedicines } = stats
  const pendingVerifications = counts.pendingPharmacies

  // Daily revenue chart data
  const dailyData = Object.entries(dailyRevenue).map(([date, value]) => ({
    label: new Date(date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
    date,
    revenue: value,
  }))

  // Pie chart data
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

  // Platform health metrics (mock fulfilment rate per spec)
  const deliveredCount = ordersByStatus.DELIVERED || 0
  const totalOrders = counts.orders || 1
  const fulfilmentRate = totalOrders > 0 ? ((deliveredCount / totalOrders) * 100) : 80
  const activeOrders = (ordersByStatus.REQUESTED || 0) + (ordersByStatus.PHARMACY_RESPONDED || 0)
    + (ordersByStatus.CONFIRMED || 0) + (ordersByStatus.PREPARING || 0)
    + (ordersByStatus.READY_FOR_PICKUP || 0) + (ordersByStatus.OUT_FOR_DELIVERY || 0)
    + (ordersByStatus.PRESCRIPTION_VERIFICATION || 0)

  const kpiCards = [
    { label: 'Total Users', value: counts.users, icon: Users, color: 'text-emerald-700 bg-emerald-50', action: () => setView('admin-users') },
    { label: 'Patients', value: counts.patients, icon: HeartPulse, color: 'text-teal-700 bg-teal-50', action: () => setView('admin-users') },
    { label: 'Doctors', value: counts.doctors, icon: Stethoscope, color: 'text-amber-700 bg-amber-50', action: () => setView('admin-users') },
    { label: 'Pharmacies', value: counts.pharmacies, sub: `${counts.approvedPharmacies} approved / ${counts.pendingPharmacies} pending`, icon: Store, color: 'text-emerald-700 bg-emerald-50', action: () => setView('admin-pharmacies') },
    { label: 'Medicines', value: counts.medicines, icon: Pill, color: 'text-teal-700 bg-teal-50', action: () => setView('admin-medicines') },
    { label: 'Total Orders', value: counts.orders, icon: ShoppingBag, color: 'text-emerald-700 bg-emerald-50', action: () => setView('admin-orders') },
  ]

  return (
    <div className="space-y-4 pb-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            {t('admin.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Platform-wide overview of users, pharmacies, orders and revenue.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label="Refresh dashboard">
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpiCards.map((k, i) => (
          <Card
            key={i}
            role="button"
            tabIndex={0}
            onClick={k.action}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && k.action()}
            className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
          >
            <CardContent className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground line-clamp-1">{k.label}</span>
                <span className={`h-7 w-7 rounded-md flex items-center justify-center ${k.color}`}>
                  <k.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="text-xl font-semibold tabular-nums">{k.value}</div>
              {k.sub && <div className="text-[11px] text-muted-foreground">{k.sub}</div>}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Revenue + pending verifications row */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-200/60">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-emerald-800/80">{t('admin.revenue')}</span>
              <Wallet className="h-4 w-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-semibold tabular-nums text-emerald-900">
              <Currency amount={revenue} />
            </div>
            <div className="text-[11px] text-emerald-700/80">Total from successful payments</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Recent Orders (7d)</span>
              <ShoppingBag className="h-4 w-4 text-teal-700" />
            </div>
            <div className="text-2xl font-semibold tabular-nums">{counts.recentOrders}</div>
            <div className="text-[11px] text-muted-foreground">Across all pharmacies</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Open Medicine Requests</span>
              <PackageOpen className="h-4 w-4 text-amber-700" />
            </div>
            <div className="text-2xl font-semibold tabular-nums">{counts.openRequests}</div>
            <div className="text-[11px] text-muted-foreground">Broadcasts awaiting response</div>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setView('admin-pharmacies')}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('admin-pharmacies')}
          className={`cursor-pointer hover:shadow-sm transition ${pendingVerifications > 0 ? 'border-rose-300 bg-rose-50/40' : 'border-emerald-200/60 bg-emerald-50/40'}`}
        >
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                {pendingVerifications > 0 ? <AlertTriangle className="h-3 w-3 text-rose-600" /> : <ShieldCheck className="h-3 w-3 text-emerald-600" />}
                Pending Verifications
              </span>
              {pendingVerifications > 0 ? (
                <Badge variant="outline" className="bg-rose-100 text-rose-800 border-rose-200 text-[10px] font-medium">
                  {pendingVerifications}
                </Badge>
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-700" />
              )}
            </div>
            <div className="text-2xl font-semibold tabular-nums">{pendingVerifications}</div>
            <div className="text-[11px] text-muted-foreground inline-flex items-center gap-0.5">
              {pendingVerifications > 0 ? 'Tap to review' : 'All pharmacies verified'} <ChevronRight className="h-3 w-3" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts row */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Daily revenue */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              Daily revenue — last 7 days
            </CardTitle>
            <CardDescription className="text-xs">From successful payments per day.</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title="No revenue in last 7 days" message="Successful payments will appear here." />
            ) : (
              <div className="h-64 w-full" role="img" aria-label="Bar chart of daily revenue for the last 7 days">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dailyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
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
                      cursor={{ fill: 'hsl(var(--muted))', opacity: 0.3 }}
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                      formatter={(v: any) => [formatINR(Math.trunc(Number(v))), 'Revenue']}
                    />
                    <Bar dataKey="revenue" fill={BAR_COLOR} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Orders by status */}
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
                    <Legend
                      wrapperStyle={{ fontSize: 11 }}
                      iconSize={8}
                      iconType="circle"
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Top medicines + Platform health */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Pill className="h-4 w-4 text-primary" />
              Top medicines by revenue
            </CardTitle>
            <CardDescription className="text-xs">Aggregated across all orders.</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedicines.length === 0 ? (
              <EmptyState icon={Pill} title="No medicines sold yet" message="Top sellers will appear here once orders are placed." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {topMedicines.map((m, i) => {
                  const max = topMedicines[0].revenue || 1
                  const pct = Math.max(8, (m.revenue / max) * 100)
                  return (
                    <div key={i} className="rounded-lg border border-border/60 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-sm truncate flex items-center gap-1.5">
                            <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-md bg-primary/10 text-primary text-[10px] font-semibold">
                              {i + 1}
                            </span>
                            <span className="truncate">{m.name}</span>
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {m.qty} unit{m.qty !== 1 ? 's' : ''} sold
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-sm"><Currency amount={m.revenue} /></div>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted/60 overflow-hidden mt-2">
                        <div className="h-full bg-gradient-to-r from-teal-500 to-emerald-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Platform health */}
        <Card className="border-emerald-200/60">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Platform health
            </CardTitle>
            <CardDescription className="text-xs">Fulfilment rate and live order flow.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <div className="text-xs text-muted-foreground">Fulfilment rate</div>
                <div className="text-2xl font-semibold tabular-nums text-emerald-700">
                  {fulfilmentRate.toFixed(1)}%
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {deliveredCount} delivered / {counts.orders} total
                </div>
              </div>
              <div className="h-16 w-16 relative shrink-0">
                <svg viewBox="0 0 36 36" className="h-16 w-16">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="hsl(var(--muted))" strokeWidth="3" />
                  <circle
                    cx="18" cy="18" r="15.5" fill="none" stroke="#0d9488" strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={`${(fulfilmentRate / 100) * 97.4} 97.4`}
                    transform="rotate(-90 18 18)"
                  />
                </svg>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border/60 p-3">
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Activity className="h-3 w-3" /> Active orders
                </div>
                <div className="text-lg font-semibold tabular-nums">{activeOrders}</div>
                <div className="text-[11px] text-muted-foreground">In progress</div>
              </div>
              <div className="rounded-lg border border-border/60 p-3">
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" /> Pending Rx verif.
                </div>
                <div className="text-lg font-semibold tabular-nums">{ordersByStatus.PRESCRIPTION_VERIFICATION || 0}</div>
                <div className="text-[11px] text-muted-foreground">Awaiting check</div>
              </div>
              <div className="rounded-lg border border-border/60 p-3">
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Store className="h-3 w-3" /> Verified pharmacies
                </div>
                <div className="text-lg font-semibold tabular-nums">{counts.approvedPharmacies}</div>
                <div className="text-[11px] text-muted-foreground">{counts.pendingPharmacies} pending</div>
              </div>
              <div className="rounded-lg border border-border/60 p-3">
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Inbox className="h-3 w-3" /> Open requests
                </div>
                <div className="text-lg font-semibold tabular-nums">{counts.openRequests}</div>
                <div className="text-[11px] text-muted-foreground">Awaiting responses</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
        <Freshness updatedAt={new Date().toISOString()} /> • Fulfilment rate uses 80% as a mock baseline until sufficient order history exists.
      </p>
    </div>
  )
}
