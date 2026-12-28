'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { PieLedgerLegend, AdminHero, HeroStat, BarRow, SkeletonRows, seriesDeltaPct, capSlices, safeNum, safeArr, LoadMore, RefreshError } from './shared'
import { Sparkline } from '@/components/design/sparkline'
import { StatHero } from '@/components/design/stat-hero'
import { ProgressRing } from '@/components/design/progress-ring'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import dynamic from 'next/dynamic'
import {
  Users, HeartPulse, Stethoscope, Store, Pill, ShoppingBag, Wallet, Activity,
  RefreshCw, ChevronRight, ShieldCheck, AlertTriangle, Clock, TrendingUp,
  PackageOpen, Inbox,
} from 'lucide-react'
import {
  ErrorState, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { ListBarChart } from '@/components/app/common/list-tools'
import { friendlyError } from '@/lib/friendly-error'
import { countOpenQueue, countRegistrationQueue } from '@/lib/admin-attention'
import { fmtDayLabel, fmtNumber } from '@/components/app/common/format-date'

// Perf: recharts lives only in ./charts, loaded lazily so the admin
// first paint (KPIs) never waits on the chart chunk. Same-height
// skeleton keeps layout stable (no CLS) while it streams in.
function ChartSkeleton({ heightClass }: { heightClass: string }) {
  return <div aria-hidden="true" className={`${heightClass} w-full animate-pulse rounded-card bg-sw-sage motion-reduce:animate-none`} />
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
  const [loadedAt, setLoadedAt] = React.useState<string | null>(null)
  const [attention, setAttention] = React.useState<{ verify: number; support: number; licences: number } | null>(null)
  const [attentionFailed, setAttentionFailed] = React.useState(false)
  const [topVisible, setTopVisible] = React.useState(10)
  const loadRef = React.useRef(false)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const raw = await api.get<any>('/admin/stats')
      const c = raw?.counts ?? {}
      const data: AdminStats = {
        counts: {
          users: safeNum(c.users), patients: safeNum(c.patients), doctors: safeNum(c.doctors),
          pharmacies: safeNum(c.pharmacies), medicines: safeNum(c.medicines), orders: safeNum(c.orders),
          approvedPharmacies: safeNum(c.approvedPharmacies), pendingPharmacies: safeNum(c.pendingPharmacies),
          openRequests: safeNum(c.openRequests), recentOrders: safeNum(c.recentOrders),
        },
        revenue: safeNum(raw?.revenue),
        ordersByStatus: Object.fromEntries(Object.entries(raw?.ordersByStatus ?? {}).map(([k, v]) => [k, safeNum(v)])),
        dailyRevenue: Object.fromEntries(Object.entries(raw?.dailyRevenue ?? {}).map(([k, v]) => [k, safeNum(v)])),
        topMedicines: safeArr<any>(raw?.topMedicines).filter(Boolean).map((m) => ({
          name: String(m.name ?? '—'), qty: safeNum(m.qty), revenue: safeNum(m.revenue),
        })),
      }
      setStats(data)
      setLoadedAt(new Date().toISOString())
      // Needs-attention asal ginati: verify queue + support + licence.
      // Counters asal API shapes par hain (admin-attention.ts): verify
      // grouped object hai, support ka asal route /tickets hai —
      // purana code dono jagah hamesha 0 deta tha (re-audit 2026-12-21).
      const [v, sup, lic] = await Promise.allSettled([
        api.get<any>('/admin/registration-requests'),
        api.get<any>('/admin/support/tickets'),
        api.get<any>('/admin/licences?status=PENDING'),
      ])
      setAttentionFailed([v, sup, lic].some((r) => r.status === 'rejected'))
      setAttention({
        verify: v.status === 'fulfilled' ? safeNum(countRegistrationQueue(v.value)) : 0,
        support: sup.status === 'fulfilled' ? safeNum(countOpenQueue(sup.value)) : 0,
        licences: lic.status === 'fulfilled' ? safeNum(countOpenQueue(lic.value)) : 0,
      })
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  if (loading && !stats) {
    return (
      <div className="space-y-4 pb-6">
        <div aria-hidden className="h-64 animate-pulse rounded-sheet bg-sw-forest motion-reduce:animate-none" />
        <SkeletonRows label={t('common.loading')} rows={4} />
      </div>
    )
  }
  if ((error && !stats) || !stats) return <ErrorState message={error || t('pat.noData')} onRetry={load} />

  const { counts, revenue, ordersByStatus, dailyRevenue, topMedicines } = stats
  const pendingVerifications = counts.pendingPharmacies
  // Headline ginati verify page wali hi: saare pending registrations
  // (pharmacy+doctor+lab+delivery+ASHA), sirf pharmacies nahi. Attention
  // load hone tak pharmacy-only count apne sahi label ke saath dikhta hai.
  const waitingRegistrations = attention?.verify ?? null
  // Headline kabhi "all verified" na kahe jab pending pharmacies bache
  // hon (verify queue kisi wajah se kam gin le to bhi) — part C bug 9.
  const effectiveWaiting = Math.max(waitingRegistrations ?? 0, pendingVerifications)
  const hasWaiting = effectiveWaiting > 0

  // Label says LAST 7 DAYS: plot exactly the last 7 days, date-sorted,
  // even if the API/mock sends more (14 points repeated weekday labels
  // and truncated on mobile — part C bug 5).
  const dailyData = Object.entries(dailyRevenue)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-7)
    .map(([date, value]) => ({
      label: fmtDayLabel(date),
      date,
      revenue: value,
    }))
  const revenueSeries = dailyData.map((d) => d.revenue)
  const revenueDelta = seriesDeltaPct(revenueSeries)
  const hasRevenue = revenueSeries.some((v) => v > 0)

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

  // Real fulfilment only — zero orders shows "—", never an invented rate.
  const deliveredCount = ordersByStatus.DELIVERED || 0
  const terminalOrders = deliveredCount + (ordersByStatus.CANCELLED || 0) + (ordersByStatus.REJECTED || 0) + (ordersByStatus.FAILED || 0) + (ordersByStatus.EXPIRED || 0)
  const fulfilmentRate = terminalOrders > 0 ? (deliveredCount / terminalOrders) * 100 : null
  const activeOrders = (ordersByStatus.REQUESTED || 0) + (ordersByStatus.PHARMACY_RESPONDED || 0)
    + (ordersByStatus.CONFIRMED || 0) + (ordersByStatus.PREPARING || 0)
    + (ordersByStatus.READY_FOR_PICKUP || 0) + (ordersByStatus.OUT_FOR_DELIVERY || 0)
    + (ordersByStatus.PRESCRIPTION_VERIFICATION || 0)
  const pharmacyTotal = counts.approvedPharmacies + counts.pendingPharmacies
  const approvedShare = pharmacyTotal > 0 ? Math.round((counts.approvedPharmacies / pharmacyTotal) * 100) : null

  // KPI chunking (48-term audit): 4 primary cards carry the platform
  // story; patients/doctors (already broken out in the Total Users
  // sub-line) drop to a compact secondary row — same real numbers,
  // no six-equal-cards wall.
  const kpiCards = [
    { label: t('admin4.dashboard.totalUsers'), value: counts.users, icon: <Users aria-hidden />, sub: t('admin6.dashboard.usersBreakdown', { patients: counts.patients, doctors: counts.doctors }), action: () => setView('admin-users') },
    { label: t('admin.pharmacies'), value: counts.pharmacies, icon: <Store aria-hidden />, sub: t('admin4.dashboard.approvedPending', { approved: counts.approvedPharmacies, pending: counts.pendingPharmacies }), action: () => setView('admin-pharmacies') },
    { label: t('admin.medicines'), value: counts.medicines, icon: <Pill aria-hidden />, sub: topMedicines[0] ? t('admin6.dashboard.topSeller', { name: topMedicines[0].name }) : undefined, action: () => setView('admin-medicines') },
    { label: t('admin4.dashboard.totalOrders'), value: counts.orders, icon: <ShoppingBag aria-hidden />, sub: t('admin6.dashboard.ordersRecent', { n: counts.recentOrders }), action: () => setView('admin-orders') },
  ]
  const secondaryKpis = [
    { label: t('doc.patients'), value: counts.patients, icon: <HeartPulse aria-hidden />, sub: counts.users > 0 ? t('admin6.dashboard.shareOfUsers', { pct: Math.round((counts.patients / counts.users) * 100) }) : undefined, action: () => setView('admin-users') },
    { label: t('adm.verify.g.doctor'), value: counts.doctors, icon: <Stethoscope aria-hidden />, sub: undefined, action: () => setView('admin-users') },
  ]

  return (
    <div className="dense-stack space-y-4 pb-6">
      <AdminHero
        eyebrow={t('admin.title')}
        title={t('admin4.dashboard.totalRevenue')}
        sub={<span aria-live="polite">{counts.orders === 0 && activeOrders === 0 && counts.openRequests === 0 ? t('admin4.dashboard.verdictSubClear') : t(counts.orders === 1 && counts.openRequests === 1 ? 'admin4.dashboard.verdictSubOneBoth' : counts.openRequests === 1 ? 'admin4.dashboard.verdictSubOneRequest' : counts.orders === 1 ? 'admin4.dashboard.verdictSubOneOrder' : 'admin4.dashboard.verdictSub', { orders: counts.orders, active: activeOrders, requests: counts.openRequests })}</span>}
        value={<Currency amount={revenue} />}
        valueLabel={t('admin4.dashboard.totalFromSuccessfulPayments')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden /><span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid items-end gap-5 lg:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-bold uppercase tracking-[0.08em] text-sw-cream/70">{t('admin4.dashboard.dailyRevenueLast7Days')}</span>
              {revenueDelta != null && (
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold tabular-nums ${revenueDelta >= 0 ? 'bg-sw-lime text-sw-forest-deep' : 'bg-destructive text-destructive-foreground'}`}>
                  {revenueDelta >= 0 ? '▲' : '▼'} {Math.abs(revenueDelta)}%
                </span>
              )}
              <span className="text-sm font-medium text-sw-cream/70">{t('admin6.dashboard.vsFirstHalf')}</span>
            </div>
            {hasRevenue ? (
              <div className="mt-2 [&_svg]:w-full">
                <Sparkline data={revenueSeries} height={56} tone="lime" label={t('admin4.dashboard.dailyRevenueLast7Days')} />
                <div aria-hidden className="mt-1 flex justify-between gap-1 text-sm font-semibold text-sw-cream/75">
                  {dailyData.map((d) => <span key={d.date} className="min-w-0 truncate">{d.label.split(' ')[0]}</span>)}
                </div>
                <p className="mt-1 text-sm font-semibold tabular-nums text-sw-cream/75">
                  {t('admin4.dashboard.peakDay', { amount: '' })}<Currency amount={Math.max(...revenueSeries)} />
                </p>
              </div>
            ) : (
              <p className="mt-2 text-base text-sw-cream/80">{t('admin4.dashboard.successfulPaymentsWillAppearHere')}</p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:gap-x-8">
            <HeroStat label={t('admin4.dashboard.recentOrders7d')} value={counts.recentOrders} />
            <HeroStat label={t('admin4.dashboard.activeOrders')} value={activeOrders} />
            <HeroStat label={t('admin4.dashboard.openRequests')} value={counts.openRequests} sub={t('admin4.dashboard.awaitingResponses')} />
          </div>
        </div>
      </AdminHero>

      {error ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {attentionFailed && !error ? <RefreshError message={t('common.error')} retryLabel={t('common.retry')} onRetry={load} /> : null}
      <ListBarChart title={t('admin4.dashboard.ordersByStatusPro')} data={pieData.map((d) => ({ label: d.name, value: d.value }))} />

      {/* Needs-attention band: verification queue with approved-share ring */}
      <button
        type="button"
        onClick={() => setView(attention && attention.verify > 0 ? 'admin-verify' : 'admin-pharmacies')}
        className={`pressable flex w-full flex-wrap items-center gap-4 rounded-card p-5 text-start shadow-[0_1px_2px_rgb(7_39_28/0.06)] transition-shadow hover:shadow-[0_12px_28px_-16px_rgb(7_39_28/0.4)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive sm:p-6 ${hasWaiting ? 'bg-sw-lime text-sw-forest-deep' : 'border border-sw-hairline bg-sw-sage text-sw-forest'}`}
      >
        {/* Ring = approved pharmacies ka share; caption bina % akela
            bina-samjhaya tha (re-audit) — asal number saath likha hai. */}
        <span className="flex shrink-0 flex-col items-center gap-1">
          <ProgressRing value={approvedShare ?? 0} size={72} label={approvedShare == null ? '—' : `${approvedShare}%`} />
          {pharmacyTotal > 0 ? (
            <span className="max-w-32 text-center text-sm font-bold leading-tight">
              {t('admin6.dashboard.approvedShare', { approved: counts.approvedPharmacies, total: pharmacyTotal })}
            </span>
          ) : null}
        </span>
        <span className="min-w-0 flex-1 basis-56">
          <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.08em]">
            {hasWaiting
              ? <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              : <ShieldCheck className="size-4 shrink-0 text-sw-olive" aria-hidden="true" />}
            {t('admin4.dashboard.pendingVerifications')}
          </span>
          <span className="mt-1 block text-2xl font-bold tracking-tight sm:text-2xl">
            {effectiveWaiting > 0
              ? waitingRegistrations != null && waitingRegistrations >= pendingVerifications
                ? t('admin6.dashboard.registrationsWaiting', { n: effectiveWaiting })
                : t('admin6.dashboard.pharmaciesWaiting', { n: effectiveWaiting })
              : waitingRegistrations != null
                ? t('admin6.dashboard.allRegistrationsVerified')
                : t('admin4.dashboard.allPharmaciesVerified')}
          </span>
          {attention ? (
            <span className="mt-1 block text-base font-bold">
              {t('pubv2.verifyRegistrations')}: {effectiveWaiting} · {t('support.admin.title')}: {attention.support} · {t('admin4.licences.queueLabel')}: {attention.licences}
            </span>
          ) : null}
          <span className="mt-0.5 block text-base font-medium opacity-80">
            {pendingVerifications > 0
              ? t('admin4.dashboard.hisaabPending', { n: pendingVerifications, recent: counts.recentOrders })
              : t('admin4.dashboard.hisaabClear', { recent: counts.recentOrders })}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sw-forest px-5 py-3 text-base font-bold text-sw-cream">
          {t('admin4.dashboard.tapToReview')}
          <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden="true" />
        </span>
      </button>

      {/* KPI StatHero row — 4 primary, then a compact secondary row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpiCards.map((k, i) => (
          <div key={k.label} className="pressable relative rounded-sheet text-start">
            <button
              type="button"
              onClick={k.action}
              aria-label={`${k.label}: ${k.value}${k.sub ? `, ${k.sub}` : ''}`}
              className="absolute inset-0 z-10 cursor-pointer rounded-sheet outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive"
            />
            <StatHero
              label={k.label}
              value={fmtNumber(k.value)}
              sub={k.sub}
              icon={k.icon}
              tone={i === 0 ? 'forest' : i % 3 === 1 ? 'mint' : 'cream'}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {secondaryKpis.map((k) => (
          <button
            key={k.label}
            type="button"
            onClick={k.action}
            aria-label={`${k.label}: ${k.value}${k.sub ? `, ${k.sub}` : ''}`}
            className="pressable flex min-h-12 flex-1 basis-56 items-center gap-3 rounded-full border border-sw-hairline bg-sw-card px-5 py-2.5 text-start focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive"
          >
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest [&_svg]:size-5">{k.icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{k.label}</span>
              {k.sub ? <span className="block text-sm font-medium text-sw-muted">{k.sub}</span> : null}
            </span>
            <span className="shrink-0 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{fmtNumber(k.value)}</span>
          </button>
        ))}
      </div>

      {/* Charts row */}
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <SectionCard eyebrow={t('admin.revenue')} title={t('admin4.dashboard.dailyRevenueLast7Days')}>
            <p className="-mt-1 mb-3 text-base text-sw-muted">{t('admin4.dashboard.fromSuccessfulPaymentsPerDay')}</p>
            {!hasRevenue ? (
              <EmptyArt kind="chart" title={t('admin4.analytics.noRevenueInLast7Days')} sub={t('admin4.dashboard.successfulPaymentsWillAppearHere')} />
            ) : (
              <DailyRevenueBarChart
                data={dailyData}
                ariaLabel={t('admin4.dashboard.barChartOfDailyRevenueFor')}
                revenueLabel={t('admin4.dashboard.revenue')}
              />
            )}
          </SectionCard>
        </div>
        <div className="lg:col-span-2">
          <SectionCard eyebrow={t('admin4.analytics.ordersByStatus')} title={t('admin4.dashboard.deliveredOfTotal', { delivered: deliveredCount, total: counts.orders })}>
            <p className="-mt-1 mb-2 text-base text-sw-muted">{t('admin4.analytics.distributionAcrossAllOrderStatuses')}</p>
            {pieData.length === 0 ? (
              <EmptyArt kind="box" title={t('order.empty')} />
            ) : (
              <>
                <OrdersByStatusPieChart data={pieData} ariaLabel={t('admin4.analytics.pieChartOfOrdersByStatus')} centerLabel={t('admin4.dashboard.totalOrders')} />
                <PieLedgerLegend data={pieData} />
              </>
            )}
          </SectionCard>
        </div>
      </div>

      {/* Top medicines + platform health */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow={t('admin4.analytics.topMedicinesByRevenue')} title={topMedicines[0] ? t('admin6.dashboard.topSeller', { name: topMedicines[0].name }) : t('admin.medicines')}>
          <p className="-mt-1 mb-2 text-base text-sw-muted">{t('admin4.dashboard.aggregatedAcrossAllOrders')}</p>
          {topMedicines.length === 0 ? (
            <EmptyArt kind="box" title={t('admin4.analytics.noMedicinesSoldYet')} sub={t('admin4.dashboard.topSellersWillAppearHereOnce')} />
          ) : (
            <div className="divide-y divide-sw-hairline">
              {topMedicines.slice(0, topVisible).map((m, i) => (
                <BarRow
                  key={`${m.name}-${i}`}
                  label={(
                    <span className="inline-flex items-center gap-2.5">
                      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sm font-bold text-sw-lime">{i + 1}</span>
                      <span className="font-bold text-sw-forest">{m.name}</span>
                    </span>
                  )}
                  value={<Currency amount={m.revenue} />}
                  pct={topMedicines[0].revenue > 0 ? (m.revenue / topMedicines[0].revenue) * 100 : 0}
                  tone={i === 0 ? 'forest' : i === 1 ? 'olive' : 'lime'}
                  sub={t('admin4.dashboard.unitsSold', { n: m.qty })}
                />
              ))}
              <LoadMore shown={Math.min(topVisible, topMedicines.length)} total={topMedicines.length}
                label={t('common.viewAll')} onMore={() => setTopVisible((v) => v + 10)} />
            </div>
          )}
        </SectionCard>

        <SectionCard eyebrow={t('admin6.dashboard.healthEyebrow')} title={t('admin4.dashboard.platformHealth')}>
          <p className="-mt-1 mb-4 text-base text-sw-muted">{t('admin4.dashboard.fulfilmentRateAndLiveOrderFlow')}</p>
          <div className="flex flex-wrap items-center gap-5">
            <ProgressRing
              value={fulfilmentRate ?? 0}
              size={120}
              label={fulfilmentRate == null ? '—' : `${fulfilmentRate.toFixed(1)}%`}
              sub={t('admin4.dashboard.fulfilmentRate')}
            />
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-lg font-bold text-sw-forest">
                {t('admin4.dashboard.deliveredOfTotal', { delivered: deliveredCount, total: counts.orders })}
              </p>
              <p className="mt-1 text-base leading-relaxed text-sw-muted">{t('admin6.dashboard.fulfilmentNote')}</p>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            {[
              { icon: <Activity className="size-4" aria-hidden />, label: t('admin4.dashboard.activeOrders'), value: activeOrders, sub: t('support.status.IN_PROGRESS') },
              { icon: <Clock className="size-4" aria-hidden />, label: t('admin4.dashboard.pendingRxVerif'), value: ordersByStatus.PRESCRIPTION_VERIFICATION || 0, sub: t('admin4.dashboard.awaitingCheck') },
              { icon: <Store className="size-4" aria-hidden />, label: t('pub2.why1.t'), value: counts.approvedPharmacies, sub: t('admin4.common.pending', { n: counts.pendingPharmacies }) },
              { icon: <Inbox className="size-4" aria-hidden />, label: t('admin4.dashboard.openRequests'), value: counts.openRequests, sub: t('admin4.dashboard.awaitingResponses') },
            ].map((s) => (
              <div key={s.label} className="rounded-card bg-sw-sage p-4">
                <div className="flex items-center gap-1.5 text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">{s.icon}{s.label}</div>
                <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-sw-forest">{s.value}</div>
                <div className="text-sm font-medium text-sw-muted">{s.sub}</div>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      <AiOpsPanel variant="admin" />

      <p className="flex items-center gap-1.5 pt-1 text-sm font-medium text-sw-muted">
        <Wallet className="size-4 shrink-0" aria-hidden="true" />
        {loadedAt ? <Freshness updatedAt={loadedAt} /> : null}
        <span aria-hidden>·</span>
        <PackageOpen className="size-4 shrink-0" aria-hidden="true" />
        {t('admin6.dashboard.realDataNote')}
      </p>
    </div>
  )
}
