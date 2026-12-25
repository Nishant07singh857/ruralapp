'use client'

import dynamic from 'next/dynamic'

const PharmacyColdChain = dynamic(() => import('./cold-chain').then(m => m.PharmacyColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag, Megaphone, CalendarClock,
  Coins, RefreshCw, ChevronRight, Store, Pill,
} from 'lucide-react'
import { ErrorState, StatusBadge, Currency, Freshness, AvailabilityPill } from '@/components/app/common/states'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Search, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { formatINR } from '@/lib/money'
import {
  ActivityFeed, AgePill, EmptyArt, PanelHead, ProgressRing, RichRow,
  SectionCard, Segmented, SkeletonRows, StatHero, StockBar, ageLabel, fmtTime,
  dailyBuckets, initials, rise, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'

interface Pharmacy { ownerDoctorId?: string | null;
  id: string
  name: string
  address: string
  city: string | null
  rating: number
}

interface InventoryItem {
  id: string
  medicineId: string
  batchNumber: string | null
  expiryDate: string | null
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  updatedAt: string
  medicine: {
    id: string
    name: string
    genericName: string | null
    manufacturer: string | null
    prescriptionRequired: boolean
  }
}

interface Summary {
  totalSkus: number
  inStock: number
  lowStock: number
  nearExpiry: number
}

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
}

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  patient?: { user?: { name: string } } | null
}

interface ResponseRow {
  id: string
  pharmacyId: string
  status: string
}

interface MedicineRequest {
  id: string
  medicineName: string
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  createdAt: string
  patient?: { user?: { name: string } } | null
  responses?: ResponseRow[]
}

interface PharmacyDashboard {
  pharmacy: Pharmacy
  inventory: InventoryItem[]
  summary: Summary
}

const LOW_STOCK_THRESHOLD = 5
const NEAR_EXPIRY_DAYS = 90

function isToday(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

function daysUntil(iso: string | null) {
  if (!iso) return Infinity
  const d = new Date(iso).getTime()
  return Math.floor((d - Date.now()) / 86400000)
}

export function PhDashboard() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [dashboard, setDashboard] = React.useState<PharmacyDashboard | null>(null)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [requests, setRequests] = React.useState<MedicineRequest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadedAt, setLoadedAt] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const [queueFilter, setQueueFilter] = React.useState<'all' | 'orders' | 'requests'>('all')
  const [tokenInput, setTokenInput] = React.useState('')
  const [tokenLoading, setTokenLoading] = React.useState(false)
  const [tokenResult, setTokenResult] = React.useState<any>(null)
  const [billing, setBilling] = React.useState(false)
  const [partialError, setPartialError] = React.useState<string | null>(null)
  const [quarantineCount, setQuarantineCount] = React.useState(0)

  const loadDashboard = React.useCallback(async () => {
    if (!pharmacyId) return
    try {
      const data = await api.get<{ pharmacy: Pharmacy; inventory: InventoryItem[]; summary: Summary }>(
        `/pharmacies/${pharmacyId}`
      )
      setDashboard({ pharmacy: data.pharmacy, inventory: data.inventory, summary: data.summary })
    } catch (e: any) {
      throw e
    }
  }, [pharmacyId])

  const loadOrders = React.useCallback(async () => {
    if (!pharmacyId) return
    const data = await api.get<{ items: Order[] }>('/orders')
    setOrders(data.items || [])
  }, [pharmacyId])

  const loadRequests = React.useCallback(async () => {
    if (!pharmacyId) return
    const data = await api.get<{ items: MedicineRequest[] }>('/medicine-requests')
    setRequests(data.items || [])
  }, [pharmacyId])

  const loadAll = React.useCallback(async () => {
    if (!pharmacyId) return
    // Refresh keeps the current screen (no skeleton flash / scroll loss);
    // skeleton only before the first successful load.
    setError(null)
    const results = await Promise.allSettled([loadDashboard(), loadOrders(), loadRequests()])
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    if (failed.length === results.length) {
      setError(friendlyError(failed[0].reason))
    } else if (failed.length > 0) {
      // One API down must not blank the whole dashboard.
      setPartialError(friendlyError(failed[0].reason))
    } else {
      setPartialError(null)
    }
    setLoadedAt(new Date().toISOString())
    setLoading(false)
  }, [pharmacyId, loadDashboard, loadOrders, loadRequests])

  React.useEffect(() => { loadAll() }, [loadAll])

  // "Live" is real: poll orders/requests every 45s while visible.
  React.useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) { void loadOrders().catch(() => {}); void loadRequests().catch(() => {}) }
    }, 45000)
    return () => clearInterval(id)
  }, [loadOrders, loadRequests])

  React.useEffect(() => {
    let alive = true
    api.get<{ items: unknown[] }>('/cold-chain/quarantine?status=QUARANTINED')
      .then((d) => { if (alive) setQuarantineCount((d.items || []).length) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  // Live updates
  React.useEffect(() => {
    const handler = () => { loadOrders(); loadRequests() }
    window.addEventListener('swasth:request-new', handler)
    window.addEventListener('swasth:request-response', handler)
    window.addEventListener('swasth:order-status', handler)
    return () => {
      window.removeEventListener('swasth:request-new', handler)
      window.removeEventListener('swasth:request-response', handler)
      window.removeEventListener('swasth:order-status', handler)
    }
  }, [loadOrders, loadRequests])

  if (!pharmacyId) {
    return <EmptyArt kind="pharmacy" title={t('pro3.pharm.noPharmacy')} sub={t('pro3.pharm.contactAdmin')} />
  }
  if (loading) return <SkeletonRows label={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={loadAll} />
  if (!dashboard) return <EmptyArt kind="pharmacy" title={t('pro3.pharm.pharmacyNotFound')} />



  const handleTokenLookup = async () => {
    if (!tokenInput.trim()) return
    setTokenLoading(true)
    try {
      // Token in POST body, never in the URL (logs/history).
      const res = await api.post<{ prescription: any }>('/pharmacy/token-lookup', { token: tokenInput.trim() })
      setTokenResult(res.prescription)
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setTokenLoading(false)
    }
  }

  const handleCreateBill = async () => {
    if (!tokenResult?.id || billing) return
    setBilling(true)
    try {
      const res = await api.post<{ order: any; idempotentReplay?: boolean }>('/pharmacy/create-bill', {
        prescriptionId: tokenResult.id,
        items: (tokenResult.items || []).map((it: any) => ({
          medicineName: it.medicineName,
          quantity: it.quantity || 1,
        })),
      })
      toast.success(t('fix3.billCreated', {
        code: res.order?.orderCode || '',
        amount: formatINR(res.order?.totalAmount || 0),
      }))
      setTokenResult(null)
      setTokenInput('')
      void loadAll()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setBilling(false)
    }
  }

  const todaysOrders = orders.filter((o) => isToday(o.createdAt))
  const openRequests = requests.filter((r) => r.status === 'OPEN' || r.status === 'RESPONDED')
  // Waiting = still needs MY action: OPEN and I have not responded.
  const waitingRequests = requests.filter(
    (r) => r.status === 'OPEN' && !(r.responses || []).some((x) => x.pharmacyId === pharmacyId),
  )
  const lowStockItems = dashboard.inventory.filter(
    (i) => i.quantity <= LOW_STOCK_THRESHOLD && i.availabilityStatus !== 'OUT_OF_STOCK'
  )
  const nearExpiryItems = dashboard.inventory.filter((i) => {
    const days = daysUntil(i.expiryDate)
    return days >= 0 && days < NEAR_EXPIRY_DAYS
  })
  const expiredItems = dashboard.inventory.filter((i) => daysUntil(i.expiryDate) < 0)
  const todaysSales = todaysOrders
    .filter((o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED' && o.status !== 'FAILED')
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0)
  const uniqueCustomers = new Set(orders.map((o) => (o as any).patient?.id || (o as any).patientId).filter(Boolean)).size

  const waitingOrders = orders.filter((o) => o.status === 'REQUESTED')
  const waitingCount = waitingRequests.length + waitingOrders.length
  const oldestWaitingIso = [...waitingOrders.map((o) => o.createdAt), ...waitingRequests.map((r) => r.createdAt)]
    .sort()[0]
  const liveOrders = orders.filter((o) => !['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status))
  const sales7 = dailyBuckets(liveOrders, 7, (o) => o.totalAmount || 0)
  const hasSales7 = sales7.some((v) => v > 0)
  const yesterdaySales = sales7[5] || 0
  const salesDeltaPct = yesterdaySales > 0
    ? Math.round(((todaysSales - yesterdaySales) / yesterdaySales) * 100)
    : null
  const totalSkus = dashboard.inventory.length
  const inStockSkus = dashboard.inventory.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK' && i.quantity > 0).length
  // Health = in stock AND not low AND not near/expired — 100% must not
  // hide 8 near-expiry batches behind a green ring.
  const healthySkus = dashboard.inventory.filter((i) =>
    i.availabilityStatus !== 'OUT_OF_STOCK' && i.quantity > LOW_STOCK_THRESHOLD &&
    daysUntil(i.expiryDate) >= NEAR_EXPIRY_DAYS,
  ).length
  const stockHealthPct = totalSkus > 0 ? Math.round((healthySkus / totalSkus) * 100) : 0
  const weekAgo = Date.now() - 7 * 86400000
  const activity = [
    ...orders.filter((o) => +new Date(o.createdAt) >= weekAgo).map((o) => ({
      at: o.createdAt,
      icon: <ShoppingBag className="h-5 w-5" aria-hidden />,
      title: t('pharmv6.dash.activityOrder', { code: o.orderCode }),
      sub: `${o.patient?.user?.name || t('pro3.pharm.patient')} · ${formatINR(o.totalAmount || 0)}`,
      time: ageLabel(t, o.createdAt),
      tone: urgencyTone(o.createdAt, o.status === 'REQUESTED'),
    })),
    ...requests.filter((r) => +new Date(r.createdAt) >= weekAgo).map((r) => ({
      at: r.createdAt,
      icon: <Megaphone className="h-5 w-5" aria-hidden />,
      title: t('pharmv6.dash.activityRequest', { name: r.medicineName }),
      sub: `${r.patient?.user?.name || t('pro3.pharm.patient')} · ${t('pro3.pharm.qtyLabel', { n: r.quantity })}`,
      time: ageLabel(t, r.createdAt),
      tone: urgencyTone(r.createdAt, r.status === 'OPEN'),
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 6)

  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.dashEyebrow')}
        title={t('phdash.title')}
        accent={t('pro3.pharm.dashAccent')}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <Store className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words font-semibold text-sw-forest">{dashboard.pharmacy.name}</span>
            {dashboard.pharmacy.rating > 0 ? (
              <span
                className="inline-flex items-center gap-1 rounded-full bg-sw-lime px-3 py-1 text-sm font-bold tabular-nums text-sw-forest"
                aria-label={t('pharmv6.dash.ratingAria', { n: dashboard.pharmacy.rating.toFixed(1) })}
              >
                <span aria-hidden>★</span> {dashboard.pharmacy.rating.toFixed(1)}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-3 py-1 text-sm font-bold text-sw-forest">
              <span aria-hidden className="size-2 rounded-full bg-sw-olive motion-safe:animate-pulse" />
              {t('pharmv2.live')}
            </span>
          </span>
        }
        actions={
          <>
            <Button variant="outline" size="sm" className="font-bold" onClick={loadAll} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined}>
              <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
            <ArrowButton size="sm" variant={waitingCount > 0 ? 'outline' : 'default'} className="font-bold" onClick={() => setView('ph-inventory-add')}>
              {t('phdash.addInventory')}
            </ArrowButton>
          </>
        }
      />

      {partialError && (
        <p role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-semibold text-destructive">
          {t('fix3.partialLoad')} {partialError}
        </p>
      )}
      {quarantineCount > 0 && (
        <p role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-bold text-destructive">
          {t.plural('fix3.quarantineAlert', quarantineCount, { n: quarantineCount })}
        </p>
      )}

      {/* Command row: queue first, money second, stock health third */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div {...rise(0)}>
          <StatHero
            tone={waitingCount > 0 ? 'forest' : 'mint'}
            icon={<ShoppingBag className="h-5 w-5" aria-hidden />}
            label={t('pharmv6.dash.queueLabel')}
            value={waitingCount}
            sub={waitingCount > 0
              ? t('pharmv6.dash.oldestWaiting', { age: ageLabel(t, oldestWaitingIso) })
              : t('pharmv6.dash.allClearHint')}
            action={
              <Button size="sm" variant={waitingCount > 0 ? 'secondary' : 'outline'} className="font-bold" onClick={() => setView(waitingOrders.length > 0 ? 'ph-orders' : 'ph-requests')}>
                {t('common.viewAll')} <ChevronRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
              </Button>
            }
          />
        </div>
        <div {...rise(1)}>
          <StatHero
            tone="mint"
            icon={<Coins className="h-5 w-5" aria-hidden />}
            label={t('fix3.salesToday')}
            value={formatINR(todaysSales)}
            sub={hasSales7 ? t('pharmv6.dash.salesTodayTrend') : t('pharmv6.dash.noSalesYet')}
            spark={hasSales7 ? sales7 : undefined}
            delta={salesDeltaPct != null ? `${salesDeltaPct >= 0 ? '+' : ''}${salesDeltaPct}%` : undefined}
            deltaLabel={salesDeltaPct != null ? t('pharmv6.dash.vsYesterday') : undefined}
            action={
              <Button size="sm" variant="outline" className="font-bold" onClick={() => setView('ph-earnings')}>
                {t('phdash.earnings')}
              </Button>
            }
          />
        </div>
        <div {...rise(2)} className="md:col-span-2 xl:col-span-1">
          <SectionCard title={t('pharmv6.dash.stockHealth')} eyebrow={t('phdash.inventory')}>
            <div className="flex flex-wrap items-center gap-4">
              <ProgressRing
                value={stockHealthPct}
                size={104}
                label={`${stockHealthPct}%`}
                sub={t('fix3.healthyShare', { n: healthySkus, total: totalSkus })}
              />
              <dl className="min-w-[150px] flex-1 space-y-2 text-base">
                <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2">
                  <dt className="text-sw-muted">{t('phdash.lowStock')}</dt>
                  <dd className={`text-xl font-bold tabular-nums ${lowStockItems.length > 0 ? 'text-destructive' : 'text-sw-forest'}`}>{lowStockItems.length}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2">
                  <dt className="text-sw-muted">{t('phdash.nearExpiry')}</dt>
                  <dd className={`text-xl font-bold tabular-nums ${nearExpiryItems.length > 0 ? 'text-destructive' : 'text-sw-forest'}`}>{nearExpiryItems.length}</dd>
                </div>
                {expiredItems.length > 0 && (
                  <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2">
                    <dt className="font-bold text-destructive">{t('fix3.expired')}</dt>
                    <dd className="text-xl font-bold tabular-nums text-destructive">{expiredItems.length}</dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-sw-muted">{t('phdash.customers')}</dt>
                  <dd className="text-xl font-bold tabular-nums text-sw-forest">{uniqueCustomers}</dd>
                </div>
              </dl>
            </div>
          </SectionCard>
        </div>
      </div>

      {dashboard.pharmacy.ownerDoctorId && (
        <Card className="rounded-card border-transparent bg-sw-mint shadow-none">
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-xl font-bold tracking-[-0.02em] text-sw-forest">
                <Tag className="h-5 w-5 text-sw-forest" aria-hidden />
                {t('pro3.pharm.tokenTitle')}
              </h3>
              <p className="text-base text-sw-muted mt-1">{t('pro3.pharm.tokenHint')}</p>
            </div>
            <div className="flex w-full sm:w-auto items-center gap-2">
              <Input
                placeholder={t('pro3.pharm.tokenPlaceholder')} aria-label={t('pro3.pharm.tokenTitle')}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTokenLookup()}
                enterKeyHint="search"
                className="min-h-14 min-w-0 flex-1 rounded-full bg-sw-card text-base sm:max-w-[220px]"
              />
              <Button onClick={handleTokenLookup} disabled={tokenLoading || !tokenInput.trim()} aria-busy={tokenLoading}>
                {tokenLoading ? <RefreshCw className="h-5 w-5 animate-spin" aria-hidden /> : <Search className="h-5 w-5" aria-hidden />}
                {t('pro3.pharm.tokenLookup')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow className="text-sm font-bold">{t('pro3.pharm.queueEyebrow')}</Eyebrow>
          <h2 className="mt-1 text-[1.5rem] font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">{t('pro3.pharm.queueTitle')} <span className="text-sw-olive">{t('pro3.pharm.queueAccent')}</span></h2>
        </div>
        <Segmented
          className="w-full min-[600px]:w-auto min-[600px]:min-w-[460px]"
          value={queueFilter}
          onChange={(v) => setQueueFilter(v as typeof queueFilter)}
          options={[
            { value: 'all', label: t('pro3.pharm.filterAll'), badge: waitingCount },
            { value: 'orders', label: t('phdash.todaysOrders'), badge: todaysOrders.length },
            { value: 'requests', label: t('pro3.pharm.openRequests'), badge: openRequests.length },
          ]}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-5">
        {queueFilter !== 'requests' && (
        <div className={queueFilter === 'all' ? 'min-w-0 lg:col-span-3' : 'min-w-0 lg:col-span-5'}>
        <SectionCard
          title={t('phdash.todaysOrders')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-base font-semibold text-sw-forest" onClick={() => setView('ph-orders')}>
              {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          }
        >
          {todaysOrders.length === 0 ? (
            <EmptyArt kind="orders" title={t('pro3.pharm.noOrdersToday')} sub={t('pro3.pharm.noOrdersTodayHint')} />
          ) : (
            <>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full border-collapse text-base">
                  <thead>
                    <tr className="border-b border-sw-hairline text-start">
                      <th scope="col" className="whitespace-nowrap px-2 py-2 text-start text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.queueTitle')}</th>
                      <th scope="col" className="whitespace-nowrap px-2 py-2 text-start text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.patient')}</th>
                      <th scope="col" className="whitespace-nowrap px-2 py-2 text-start text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.amount')}</th>
                      <th scope="col" className="whitespace-nowrap px-2 py-2 text-start text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.status')}</th>
                      <th scope="col" className="px-2 py-2"><span className="sr-only">{t('common.viewDetails')}</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sw-sage">
                    {todaysOrders.slice(0, 5).map((o) => (
                      <tr key={o.id} className="transition-[background-color] duration-200 ease-out hover:bg-sw-sage">
                        <td className="px-2 py-3">
                          <span className="whitespace-nowrap font-bold text-sw-forest">{o.orderCode}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-2 text-sm tabular-nums text-sw-muted">
                            {fmtTime(o.createdAt)} · {t('pro3.pharm.itemCount', { n: o.items?.length || 0 })}
                            <AgePill t={t} iso={o.createdAt} open={o.status === 'REQUESTED'} />
                          </span>
                        </td>
                        <td className="max-w-[180px] truncate px-2 py-3">{o.patient?.user?.name || t('pro3.pharm.patient')}</td>
                        <td className="px-2 py-3 font-bold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></td>
                        <td className="px-2 py-3"><StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} /></td>
                        <td className="px-2 py-3 text-end">
                          <Button size="sm" variant={o.status === 'REQUESTED' ? 'default' : 'outline'} arrowChip={o.status === 'REQUESTED'} className="font-bold" onClick={() => setView('ph-order-detail', { id: o.id })}>
                            {t('common.viewDetails')}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-2 lg:hidden">
                {todaysOrders.slice(0, 5).map((o, i) => (
                  <div key={o.id} {...rise(i)}>
                    <RichRow
                      avatarText={initials(o.patient?.user?.name || t('pro3.pharm.patient'))}
                      title={o.orderCode}
                      sub={`${o.patient?.user?.name || t('pro3.pharm.patient')} · ${t('pro3.pharm.itemCount', { n: o.items?.length || 0 })}`}
                      right={(
                        <span className="flex flex-col items-end gap-1.5">
                          <span className="text-lg font-bold tabular-nums text-sw-forest">{formatINR(o.totalAmount)}</span>
                          <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                          <AgePill t={t} iso={o.createdAt} open={o.status === 'REQUESTED'} />
                        </span>
                      )}
                      chevron
                      onClick={() => setView('ph-order-detail', { id: o.id })}
                    />
                  </div>
                ))}
              </div>
              {todaysOrders.length > 5 && (
                <p className="mt-2 text-base font-bold text-sw-forest">{t('fix3.moreCount', { n: todaysOrders.length - 5 })}</p>
              )}
            </>
          )}
        </SectionCard>
        </div>
        )}

        {queueFilter !== 'orders' && (
        <div className={queueFilter === 'all' ? 'min-w-0 lg:col-span-2' : 'min-w-0 lg:col-span-5'}>
        <SectionCard
          title={t('pro3.pharm.openRequests')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-base font-semibold text-sw-forest" onClick={() => setView('ph-requests')}>
              {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          }
        >
          {openRequests.length === 0 ? (
            <EmptyArt kind="requests" title={t('pro3.pharm.noOpenRequests')} sub={t('pro3.pharm.noOpenRequestsHint')} />
          ) : (
            <div className="space-y-2">
              {openRequests.slice(0, 5).map((r, i) => {
                const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
                return (
                  <div key={r.id} {...rise(i)}>
                    <RichRow
                      icon={<Megaphone className="h-5 w-5" aria-hidden />}
                      title={r.medicineName}
                      sub={`${t('pro3.pharm.qtyLabel', { n: r.quantity })} · ${r.patient?.user?.name || t('pro3.pharm.patient')} · ${t('pro3.pharm.responseCount', { n: (r.responses || []).length })}`}
                      meta={<AgePill t={t} iso={r.createdAt} open={!alreadyResponded} />}
                      status={alreadyResponded ? t('phdash.responded') : t('phdash.respond')}
                      statusTone={alreadyResponded ? 'olive' : urgencyTone(r.createdAt, true)}
                      chevron
                      onClick={() => setView('ph-request-detail', { id: r.id })}
                    />
                  </div>
                )
              })}
              {openRequests.length > 5 && (
                <p className="text-base font-bold text-sw-forest">{t('fix3.moreCount', { n: openRequests.length - 5 })}</p>
              )}
            </div>
          )}
        </SectionCard>
        </div>
        )}
      </div>

      {/* Licence after the queue it must never block (laptop shot: the
          form pushed Today's queue below the fold). */}
      <details className="rounded-card border border-sw-hairline bg-sw-card px-4 py-3">
        <summary className="min-h-12 cursor-pointer text-base font-bold text-sw-forest">{t('fix3.licenceDetails')}</summary>
        <div className="pt-3"><LicencePanel entityType="pharmacy" /></div>
      </details>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionCard
          title={t('phdash.lowStock')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-base font-semibold text-sw-forest" onClick={() => setView('ph-inventory')}>
              {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          }
        >
          {lowStockItems.length === 0 ? (
            <EmptyArt kind="stock" title={t('pro3.pharm.noLowStock')} sub={t('pro3.pharm.noLowStockHint')} />
          ) : (
            <div className="space-y-3">
              {lowStockItems.slice(0, 5).map((inv, i) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setView('ph-inventory')}
                  {...rise(i)}
                  className="pressable block w-full rounded-card border border-sw-hairline bg-sw-card p-4 text-start transition-[border-color,background-color] duration-200 ease-out hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 truncate text-base font-bold text-sw-forest">
                        <Pill className="h-4 w-4 shrink-0 text-sw-olive" aria-hidden /> {inv.medicine.name}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-sw-muted">
                        <AvailabilityPill status={inv.availabilityStatus} t={t} />
                        {inv.batchNumber ? t('pro3.pharm.batchLabel', { batch: inv.batchNumber }) : null}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold tabular-nums ${inv.quantity === 0 ? 'bg-destructive/10 text-destructive' : 'bg-sw-lime text-sw-forest'}`}>
                      {t('pro3.pharm.leftCount', { n: inv.quantity })}
                    </span>
                  </span>
                  <span className="mt-3 block">
                    <StockBar quantity={inv.quantity} threshold={LOW_STOCK_THRESHOLD} label={t('pro3.pharm.leftCount', { n: inv.quantity })} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={t('phdash.nearExpiry')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-base font-semibold text-sw-forest" onClick={() => setView('ph-inventory')}>
              {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          }
        >
          {nearExpiryItems.length === 0 ? (
            <EmptyArt kind="calendar" title={t('pro3.pharm.noNearExpiry')} sub={t('pro3.pharm.noNearExpiryHint')} />
          ) : (
            <div className="space-y-2">
              {[...nearExpiryItems].sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate)).slice(0, 5).map((inv, i) => {
                const days = daysUntil(inv.expiryDate)
                return (
                  <div key={inv.id} {...rise(i)}>
                    <RichRow
                      icon={<CalendarClock className="h-5 w-5" aria-hidden />}
                      title={inv.medicine.name}
                      sub={`${inv.batchNumber ? `${t('pro3.pharm.batchLabel', { batch: inv.batchNumber })} · ` : ''}${t('pro3.pharm.qtyLabel', { n: inv.quantity })}`}
                      status={t('pro3.pharm.dayCount', { n: days })}
                      statusTone={days < 30 ? 'danger' : 'amber'}
                      chevron
                      onClick={() => setView('ph-inventory')}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </SectionCard>
      </div>

      {expiredItems.length > 0 && (
        <SectionCard title={t('fix3.expired')} eyebrow={t('phdash.inventory')}>
          <div className="space-y-2">
            {[...expiredItems].sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate)).slice(0, 5).map((inv, i) => (
              <div key={inv.id} {...rise(i)}>
                <RichRow
                  icon={<CalendarClock className="h-5 w-5" aria-hidden />}
                  title={inv.medicine.name}
                  sub={`${inv.batchNumber ? `${t('pro3.pharm.batchLabel', { batch: inv.batchNumber })} · ` : ''}${t('pro3.pharm.qtyLabel', { n: inv.quantity })}`}
                  status={t('fix3.expiredDaysAgo', { n: Math.abs(daysUntil(inv.expiryDate)) })}
                  statusTone="danger"
                  chevron
                  onClick={() => setView('ph-inventory')}
                />
              </div>
            ))}
            {expiredItems.length > 5 && (
              <p className="text-base font-bold text-destructive">{t('fix3.moreCount', { n: expiredItems.length - 5 })}</p>
            )}
          </div>
        </SectionCard>
      )}

      {activity.length > 0 && (
        <SectionCard title={t('pharmv6.dash.activityTitle')} eyebrow={t('pharmv2.live')}>
          <ActivityFeed items={activity} />
        </SectionCard>
      )}

      <p className="flex items-center gap-1 pt-1 text-sm text-sw-muted">
        {loadedAt ? <Freshness updatedAt={loadedAt} /> : null} • {t('pro3.pharm.dashLiveNote')}
      </p>

      {/* Token Result Dialog */}
      <Dialog open={!!tokenResult} onOpenChange={(open) => !open && setTokenResult(null)}>
        <DialogContent showCloseButton={false} className="max-w-md">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
              {t('pro3.pharm.prescriptionNo', { token: tokenResult?.tokenNumber ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t('pro3.pharm.prescribedBy', { doctor: tokenResult?.doctorName || tokenResult?.doctor?.user?.name || '' })}
              {tokenResult?.patient?.user?.name ? (
                <span className="mt-1 block text-base font-bold text-sw-forest">
                  {tokenResult.patient.dob
                    ? t('fix3.patientAge', {
                        name: tokenResult.patient.user.name,
                        age: Math.max(0, Math.floor((Date.now() - +new Date(tokenResult.patient.dob)) / 31557600000)),
                      })
                    : tokenResult.patient.user.name}
                </span>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-3">
            <div className="rounded-card border border-sw-hairline bg-sw-sage p-4">
              <h4 className="mb-2 text-lg font-bold text-sw-forest">{t('pro3.pharm.prescribedMedicines')}</h4>
              {tokenResult?.items?.length > 0 ? (
                <ul className="space-y-2 text-base text-sw-ink">
                  {tokenResult.items.map((item: any, idx: number) => (
                    <li key={idx} className="flex justify-between border-b border-sw-hairline pb-1 last:border-0 last:pb-0">
                      <span>{item.medicineName} {item.strength && `(${item.strength})`}</span>
                      <span className="font-bold">{t('pro3.pharm.qtyLabel', { n: item.quantity })}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-base text-sw-muted">{t('pro3.pharm.noItemsFound')}</p>
              )}
            </div>

            {tokenResult?.discountAmount > 0 && (
              <div className="flex items-center justify-between rounded-card bg-sw-mint px-4 py-3 text-base text-sw-forest">
                <span className="font-bold">{t('pro3.pharm.doctorDiscount')}</span>
                <span className="text-xl font-bold tabular-nums"><Currency amount={tokenResult.discountAmount} /></span>
              </div>
            )}
            
            {tokenResult?.notes && (
              <div className="text-base">
                <span className="font-medium text-sw-muted">{t('pro3.pharm.notesLabel')} </span>
                {tokenResult.notes}
              </div>
            )}
          </div>
          
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setTokenResult(null)} disabled={billing}>{t('pro3.pharm.close')}</Button>
            <Button onClick={handleCreateBill} disabled={billing || !tokenResult?.items?.length} aria-busy={billing}>
              {billing ? t('fix3.billCreating') : t('pro3.pharm.createBill')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AiOpsPanel variant="pharmacy" />
      <PharmacyColdChain />
    </div>
  )



}
