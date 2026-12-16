'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PieLedgerLegend } from './shared'
import dynamic from 'next/dynamic'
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

// Perf: recharts lives only in ./charts, loaded lazily so the admin
// first paint (KPIs) never waits on the chart chunk. Same-height
// skeleton keeps layout stable (no CLS) while it streams in.
function ChartSkeleton({ heightClass }: { heightClass: string }) {
  return <div aria-hidden="true" className={`${heightClass} w-full animate-pulse rounded-[1.25rem] bg-sw-sage motion-reduce:animate-none`} />
}
const DailyRevenueBarChart = dynamic(
  () => import('./charts').then(m => m.DailyRevenueBarChart),
  { ssr: false, loading: () => <ChartSkeleton heightClass="h-64" /> },
)
const OrdersByStatusPieChart = dynamic(
  () => import('./charts').then(m => m.OrdersByStatusPieChart),
  { ssr: false, loading: () => <ChartSkeleton heightClass="h-56" /> },
)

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
    { label: t('admin4.dashboard.totalUsers'), value: counts.users, icon: Users, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-users') },
    { label: t('doc.patients'), value: counts.patients, icon: HeartPulse, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-users') },
    { label: t('adm.verify.g.doctor'), value: counts.doctors, icon: Stethoscope, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-users') },
    { label: t('admin.pharmacies'), value: counts.pharmacies, sub: t('admin4.dashboard.approvedPending', { approved: counts.approvedPharmacies, pending: counts.pendingPharmacies }), icon: Store, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-pharmacies') },
    { label: t('admin.medicines'), value: counts.medicines, icon: Pill, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-medicines') },
    { label: t('admin4.dashboard.totalOrders'), value: counts.orders, icon: ShoppingBag, color: 'text-sw-forest bg-sw-mint', action: () => setView('admin-orders') },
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
            <span className="flex shrink-0 items-center gap-2">
              <span className="nadi-row-value">{k.value}</span>
              <ChevronRight className="size-5 text-sw-olive rtl:-scale-x-100" aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>

      {/* Revenue ledger + pending verifications — editorial, no stat dabbe */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="border-y border-sw-hairline py-5 lg:col-span-2" aria-label={t('admin.revenue')}>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div className="min-w-0">
              <div className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{t('admin.revenue')}</div>
              <div className="mt-1 text-4xl font-bold tracking-tight tabular-nums text-sw-forest">
                <Currency amount={revenue} />
              </div>
              <div className="mt-1 text-sm font-bold text-sw-muted">{t('admin4.dashboard.totalFromSuccessfulPayments')}</div>
            </div>
            <dl className="grid grid-cols-2 gap-x-10 gap-y-3">
              <div>
                <dt className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{t('admin4.dashboard.recentOrders7d')}</dt>
                <dd className="mt-0.5 text-2xl font-bold tracking-tight tabular-nums text-sw-forest">{counts.recentOrders}</dd>
              </div>
              <div>
                <dt className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted">{t('admin4.dashboard.openMedicineRequests')}</dt>
                <dd className="mt-0.5 text-2xl font-bold tracking-tight tabular-nums text-sw-forest">{counts.openRequests}</dd>
              </div>
            </dl>
          </div>
        </section>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => setView('admin-pharmacies')}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('admin-pharmacies')}
          className={`pressable cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${pendingVerifications > 0 ? 'border-transparent bg-sw-lime' : 'border-sw-hairline bg-sw-sage'}`}
        >
          <CardContent className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold uppercase tracking-[0.06em] text-sw-muted flex items-center gap-1.5">
                {pendingVerifications > 0 ? <AlertTriangle className="size-4 text-sw-forest" aria-hidden="true" /> : <ShieldCheck className="size-4 text-sw-olive" aria-hidden="true" />}
                {t('admin4.dashboard.pendingVerifications')}
              </span>
              {pendingVerifications > 0 ? (
                <Badge variant="outline" className="border-transparent bg-sw-forest text-[13px] font-bold text-sw-lime">
                  {pendingVerifications}
                </Badge>
              ) : (
                <ShieldCheck className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />
              )}
            </div>
            <div className="text-4xl font-bold tracking-tight tabular-nums text-sw-forest">{pendingVerifications}</div>
            <div className="inline-flex items-center gap-0.5 text-sm font-bold text-sw-forest">
              {pendingVerifications > 0 ? t('admin4.dashboard.tapToReview') : t('admin4.dashboard.allPharmaciesVerified')} <ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts row */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Daily revenue */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <TrendingUp className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.dashboard.dailyRevenueLast7Days')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.fromSuccessfulPaymentsPerDay')}</CardDescription>
          </CardHeader>
          <CardContent>
            {dailyData.length === 0 || dailyData.every((d) => d.revenue === 0) ? (
              <EmptyState icon={TrendingUp} title={t('admin4.analytics.noRevenueInLast7Days')} message={t('admin4.dashboard.successfulPaymentsWillAppearHere')} />
            ) : (
              <DailyRevenueBarChart
                data={dailyData}
                ariaLabel={t('admin4.dashboard.barChartOfDailyRevenueFor')}
                revenueLabel={t('admin4.dashboard.revenue')}
              />
            )}
          </CardContent>
        </Card>

        {/* Orders by status */}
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
      </div>

      {/* Top medicines + Platform health */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.analytics.topMedicinesByRevenue')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.aggregatedAcrossAllOrders')}</CardDescription>
          </CardHeader>
          <CardContent>
            {topMedicines.length === 0 ? (
              <EmptyState icon={Pill} title={t('admin4.analytics.noMedicinesSoldYet')} message={t('admin4.dashboard.topSellersWillAppearHereOnce')} />
            ) : (
              <div className="max-h-96 divide-y divide-sw-hairline overflow-y-auto pe-1">
                {topMedicines.map((m, i) => {
                  const max = topMedicines[0].revenue || 1
                  const pct = Math.max(8, (m.revenue / max) * 100)
                  return (
                    <div key={i} className="py-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 break-words text-base font-bold text-sw-ink">
                            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-sw-forest text-[13px] font-bold text-sw-lime">
                              {i + 1}
                            </span>
                            <span className="min-w-0 break-words">{m.name}</span>
                          </div>
                          <div className="text-[13px] text-sw-muted mt-0.5">
                            {t('admin4.dashboard.unitsSold', { n: m.qty })}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-lg font-bold tabular-nums text-sw-forest"><Currency amount={m.revenue} /></div>
                        </div>
                      </div>
                      <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-sw-sage" aria-hidden="true">
                        <div className="h-full rounded-full bg-sw-olive" style={{ width: `${pct}%` }} />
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
            <CardTitle className="text-xl font-bold tracking-tight text-sw-forest flex items-center gap-2">
              <ShieldCheck className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{t('admin4.dashboard.platformHealth')}</CardTitle>
            <CardDescription className="text-base text-sw-muted">{t('admin4.dashboard.fulfilmentRateAndLiveOrderFlow')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.fulfilmentRate')}</div>
                <div className="text-4xl font-bold tracking-tight tabular-nums text-sw-forest">
                  {fulfilmentRate.toFixed(1)}%
                </div>
                <div className="text-[13px] text-sw-muted">
                  {t('admin4.dashboard.deliveredOfTotal', { delivered: deliveredCount, total: counts.orders })}
                </div>
              </div>
              <div className="h-16 w-16 relative shrink-0">
                <svg viewBox="0 0 36 36" className="h-16 w-16">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--sw-sage)" strokeWidth="3.5" />
                  <circle
                    cx="18" cy="18" r="15.5" fill="none" stroke="var(--sw-forest)" strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray={`${(fulfilmentRate / 100) * 97.4} 97.4`}
                    transform="rotate(-90 18 18)"
                  />
                </svg>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-[1.25rem] bg-sw-sage p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Activity className="h-3 w-3" />{t('admin4.dashboard.activeOrders')}</div>
                <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-sw-forest">{activeOrders}</div>
                <div className="text-[13px] text-sw-muted">{t('support.status.IN_PROGRESS')}</div>
              </div>
              <div className="rounded-[1.25rem] bg-sw-sage p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" />{t('admin4.dashboard.pendingRxVerif')}</div>
                <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-sw-forest">{ordersByStatus.PRESCRIPTION_VERIFICATION || 0}</div>
                <div className="text-[13px] text-sw-muted">{t('admin4.dashboard.awaitingCheck')}</div>
              </div>
              <div className="rounded-[1.25rem] bg-sw-sage p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Store className="h-3 w-3" />{t('pub2.why1.t')}</div>
                <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-sw-forest">{counts.approvedPharmacies}</div>
                <div className="text-[13px] text-sw-muted">{t('admin4.common.pending', { n: counts.pendingPharmacies })}</div>
              </div>
              <div className="rounded-[1.25rem] bg-sw-sage p-4">
                <div className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                  <Inbox className="h-3 w-3" />{t('admin4.dashboard.openRequests')}</div>
                <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight text-sw-forest">{counts.openRequests}</div>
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
