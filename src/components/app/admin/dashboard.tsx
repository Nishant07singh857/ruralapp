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
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { useUiMode, ProBarChart } from '@/components/app/common/pro-mode'
import { WorkVerdict } from '@/components/app/common/work-verdict'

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
const PIE_COLORS = ['var(--sw-forest)', 'var(--sw-olive)', 'var(--sw-lime)', 'var(--sw-muted)', 'var(--sw-forest-deep)', 'var(--sw-sage)']
const BAR_COLOR = 'var(--sw-forest)'

export function AdminDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [stats, setStats] = React.useState<AdminStats | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const { isPro } = useUiMode()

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
  if (error || !stats) return <ErrorState message={error || t('pat.noData')} onRetry={load} />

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

  // Platform health metrics (mock fulfilment rate per spec)
  const deliveredCount = ordersByStatus.DELIVERED || 0
  const totalOrders = counts.orders || 1
  const fulfilmentRate = totalOrders > 0 ? ((deliveredCount / totalOrders) * 100) : 80
  const activeOrders = (ordersByStatus.REQUESTED || 0) + (ordersByStatus.PHARMACY_RESPONDED || 0)
    + (ordersByStatus.CONFIRMED || 0) + (ordersByStatus.PREPARING || 0)
    + (ordersByStatus.READY_FOR_PICKUP || 0) + (ordersByStatus.OUT_FOR_DELIVERY || 0)
    + (ordersByStatus.PRESCRIPTION_VERIFICATION || 0)

  const kpiCards = [
    { label: t('admin4.dashboard.totalUsers'), value: counts.users, icon: Users, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-users') },
    { label: t('doc.patients'), value: counts.patients, icon: HeartPulse, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-users') },
    { label: t('adm.verify.g.doctor'), value: counts.doctors, icon: Stethoscope, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-users') },
    { label: t('admin.pharmacies'), value: counts.pharmacies, sub: t('admin4.dashboard.approvedPending', { approved: counts.approvedPharmacies, pending: counts.pendingPharmacies }), icon: Store, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-pharmacies') },
    { label: t('admin.medicines'), value: counts.medicines, icon: Pill, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-medicines') },
    { label: t('admin4.dashboard.totalOrders'), value: counts.orders, icon: ShoppingBag, color: 'text-sw-olive bg-sw-mint', action: () => setView('admin-orders') },
  ]

  return (
    <div className={isPro ? 'pro-dense space-y-3 pb-4' : 'space-y-4 pb-4'}>
<WorkVerdict
        eyebrow={t('admin.title')}
        value={<Currency amount={revenue} />}
        sentence={t('admin4.dashboard.totalRevenue')}
        sub={t('admin4.dashboard.verdictSub', { orders: counts.orders, active: activeOrders, requests: counts.openRequests })}
        hisaab={pendingVerifications > 0
          ? t('admin4.dashboard.hisaabPending', { n: pendingVerifications, recent: counts.recentOrders })
          : t('admin4.dashboard.hisaabClear', { recent: counts.recentOrders })}
        action={<Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>}
      />

      {isPro && <ProBarChart title={t('admin4.dashboard.ordersByStatusPro')} data={pieData.map((d) => ({ label: d.name, value: d.value }))} />}

{/* Open rows, no KPI card grid (नदी-बही, papa correction: no book grid) */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-12">
        {kpiCards.map((k, i) => (
          <button
            key={i}
            type="button"
            onClick={k.action}
            className="nadi-row pressable cursor-pointer"
            aria-label={`${k.label}: ${k.value}${k.sub ? `, ${k.sub}` : ''}`}
          >
            <span className="min-w-0">
              <span className="inline-flex items-center gap-2 text-base text-sw-muted">
                <k.icon className="h-4 w-4 text-sw-olive" aria-hidden="true" />{k.label}
              </span>
              {k.sub && <span className="block text-[13px] text-sw-muted mt-0.5">{k.sub}</span>}
            </span>
            <span className="nadi-row-value">{k.value}</span>
          </button>
        ))}
      </div>

      {/* Revenue + pending verifications row */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="aangan-dots">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-sw-muted">{t('admin.revenue')}</span>
              <Wallet className="h-4 w-4 text-sw-olive" />
            </div>
            <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest text-sw-ink">
              <Currency amount={revenue} />
            </div>
            <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.totalFromSuccessfulPayments')}</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-sw-muted">{t('admin4.dashboard.recentOrders7d')}</span>
              <ShoppingBag className="h-4 w-4 text-sw-olive" />
            </div>
            <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{counts.recentOrders}</div>
            <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.acrossAllPharmacies')}</div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-sw-muted">{t('admin4.dashboard.openMedicineRequests')}</span>
              <PackageOpen className="h-4 w-4 text-sw-olive" />
            </div>
            <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{counts.openRequests}</div>
            <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.broadcastsAwaitingResponse')}</div>
          </CardContent>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setView('admin-pharmacies')}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('admin-pharmacies')}
          className={`pressable cursor-pointer  ${pendingVerifications > 0 ? 'border-destructive/40 bg-destructive/5' : 'border-sw-hairline bg-sw-sage'}`}
        >
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-sw-muted flex items-center gap-1">
                {pendingVerifications > 0 ? <AlertTriangle className="h-3 w-3 text-destructive" /> : <ShieldCheck className="h-3 w-3 text-sw-olive" />}
                {t('admin4.dashboard.pendingVerifications')}
              </span>
              {pendingVerifications > 0 ? (
                <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/30 text-[13px] font-bold">
                  {pendingVerifications}
                </Badge>
              ) : (
                <ShieldCheck className="h-4 w-4 text-sw-olive" />
              )}
            </div>
            <div className="text-5xl font-medium tracking-tight tabular-nums text-sw-forest">{pendingVerifications}</div>
            <div className="text-[13px] text-sw-muted inline-flex items-center gap-0.5">
              {pendingVerifications > 0 ? t('admin4.dashboard.tapToReview') : t('admin4.dashboard.allPharmaciesVerified')} <ChevronRight className="h-3 w-3" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts row */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Daily revenue */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-sw-olive" />{t('admin4.dashboard.dailyRevenueLast7Days')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.fromSuccessfulPaymentsPerDay')}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title={t('admin4.analytics.noRevenueInLast7Days')} message={t('admin4.dashboard.successfulPaymentsWillAppearHere')} />
            ) : (
              <div className="h-64 w-full" role="img" aria-label={t('admin4.dashboard.barChartOfDailyRevenueFor')}>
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
                      formatter={(v: any) => [formatINR(Math.trunc(Number(v))), t('admin4.dashboard.revenue')]}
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
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <Pill className="h-4 w-4 text-sw-olive" />{t('admin4.analytics.topMedicinesByRevenue')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.aggregatedAcrossAllOrders')}</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedicines.length === 0 ? (
              <EmptyState icon={Pill} title={t('admin4.analytics.noMedicinesSoldYet')} message={t('admin4.dashboard.topSellersWillAppearHereOnce')} />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {topMedicines.map((m, i) => {
                  const max = topMedicines[0].revenue || 1
                  const pct = Math.max(8, (m.revenue / max) * 100)
                  return (
                    <div key={i} className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-base truncate flex items-center gap-1.5">
                            <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-[1.25rem] bg-sw-mint text-sw-olive text-[13px] font-semibold">
                              {i + 1}
                            </span>
                            <span className="truncate">{m.name}</span>
                          </div>
                          <div className="text-[13px] text-sw-muted mt-0.5">
                            {t('admin4.dashboard.unitsSold', { n: m.qty })}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-semibold text-base"><Currency amount={m.revenue} /></div>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-sw-sage overflow-hidden mt-2">
                        <div className="h-full bg-sw-forest" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Platform health */}
        <Card className="border-sw-hairline">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-sw-olive" />{t('admin4.dashboard.platformHealth')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.fulfilmentRateAndLiveOrderFlow')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.fulfilmentRate')}</div>
                <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest text-sw-olive">
                  {fulfilmentRate.toFixed(1)}%
                </div>
                <div className="text-[13px] text-sw-muted">
                  {t('admin4.dashboard.deliveredOfTotal', { delivered: deliveredCount, total: counts.orders })}
                </div>
              </div>
              <div className="h-16 w-16 relative shrink-0">
                <svg viewBox="0 0 36 36" className="h-16 w-16">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="hsl(var(--muted))" strokeWidth="3" />
                  <circle
                    cx="18" cy="18" r="15.5" fill="none" stroke="var(--sw-olive)" strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={`${(fulfilmentRate / 100) * 97.4} 97.4`}
                    transform="rotate(-90 18 18)"
                  />
                </svg>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Activity className="h-3 w-3" />{t('admin4.dashboard.activeOrders')}</div>
                <div className="text-lg font-semibold tabular-nums">{activeOrders}</div>
                <div className="text-[13px] text-sw-muted">{t('support.status.IN_PROGRESS')}</div>
              </div>
              <div className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />{t('admin4.dashboard.pendingRxVerif')}</div>
                <div className="text-lg font-semibold tabular-nums">{ordersByStatus.PRESCRIPTION_VERIFICATION || 0}</div>
                <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.awaitingCheck')}</div>
              </div>
              <div className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Store className="h-3 w-3" />{t('pub2.why1.t')}</div>
                <div className="text-lg font-semibold tabular-nums">{counts.approvedPharmacies}</div>
                <div className="text-[13px] text-sw-muted">{t('admin4.common.pending', { n: counts.pendingPharmacies })}</div>
              </div>
              <div className="rounded-[1.75rem] border border-sw-hairline bg-sw-card p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Inbox className="h-3 w-3" />{t('admin4.dashboard.openRequests')}</div>
                <div className="text-lg font-semibold tabular-nums">{counts.openRequests}</div>
                <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.awaitingResponses')}</div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <AiOpsPanel variant="admin" />

      <p className="text-[13px] text-sw-muted flex items-center gap-1 pt-1">
        <Freshness updatedAt={new Date().toISOString()} />{t('admin4.dashboard.fulfilmentRateUses80AsA')}</p>
    </div>
  )
}
