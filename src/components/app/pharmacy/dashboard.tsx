'use client'

import dynamic from 'next/dynamic'

const PharmacyColdChain = dynamic(() => import('./cold-chain').then(m => m.PharmacyColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag, Megaphone, CalendarClock,
  Coins, RefreshCw, ChevronRight, Store, Pill, Plus, X,
} from 'lucide-react'
import { ErrorState, StatusBadge, Currency, Freshness, AvailabilityPill } from '@/components/app/common/states'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Search, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { formatINR } from '@/lib/money'
import {
  ActivityFeed, AgePill, AvatarStack, BoardColumn, EmptyArt, PanelHead,
  ProgressRing, ProgressTrack, RichRow, SectionCard, Segmented, SkeletonRows,
  StatHero, StockBar, TagPill, ageLabel, fmtTime,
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
  const [boardQuery, setBoardQuery] = React.useState('')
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

  // ---- Board groups (real statuses only; waiting = needs my action,
  // oldest first so action-first is literal). Search filters cards
  // only — KPI numbers above stay the full real counts.
  const q = boardQuery.trim().toLowerCase()
  const matchOrder = (o: Order) => !q
    || o.orderCode.toLowerCase().includes(q)
    || (o.patient?.user?.name || '').toLowerCase().includes(q)
    || (o.items || []).some((it) => it.medicineName.toLowerCase().includes(q))
  const matchRequest = (r: MedicineRequest) => !q
    || r.medicineName.toLowerCase().includes(q)
    || (r.patient?.user?.name || '').toLowerCase().includes(q)
  const byOldest = <T extends { createdAt: string }>(rows: T[]) =>
    [...rows].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
  const byNewest = <T extends { createdAt: string }>(rows: T[]) =>
    [...rows].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))

  type BoardItem =
    | { kind: 'order'; order: Order }
    | { kind: 'request'; request: MedicineRequest }
  const orderItems = (rows: Order[]): BoardItem[] =>
    rows.filter(matchOrder).map((order) => ({ kind: 'order' as const, order }))
  const requestItems = (rows: MedicineRequest[]): BoardItem[] =>
    rows.filter(matchRequest).map((request) => ({ kind: 'request' as const, request }))

  const respondedRequests = openRequests.filter(
    (r) => r.status === 'RESPONDED' || (r.responses || []).some((x) => x.pharmacyId === pharmacyId),
  )
  const progressOrders = todaysOrders.filter((o) =>
    ['CONFIRMED', 'PREPARING', 'PRESCRIPTION_VERIFICATION', 'PHARMACY_RESPONDED', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'].includes(o.status))
  const deliveredOrders = todaysOrders.filter((o) => o.status === 'DELIVERED')
  const closedOrders = todaysOrders.filter((o) => ['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status))

  const columns: {
    key: string
    label: string
    dotClass: string
    items: BoardItem[]
    empty: string
    viewAll: () => void
  }[] = [
    {
      key: 'waiting',
      label: t('pharmv6.urgency.waiting'),
      dotClass: 'bg-[#c6922a]',
      items: [
        ...(queueFilter !== 'requests' ? orderItems(byOldest(waitingOrders)) : []),
        ...(queueFilter !== 'orders' ? requestItems(byOldest(waitingRequests)) : []),
      ].sort((a, b) => {
        const at = a.kind === 'order' ? a.order.createdAt : a.request.createdAt
        const bt = b.kind === 'order' ? b.order.createdAt : b.request.createdAt
        return at < bt ? -1 : 1
      }),
      empty: t('pharmv6.dash.allClearHint'),
      viewAll: () => setView(waitingOrders.length > 0 && queueFilter !== 'requests' ? 'ph-orders' : 'ph-requests'),
    },
    {
      key: 'progress',
      label: t('appt.status.IN_PROGRESS'),
      dotClass: 'bg-[#1d5c8a] dark:bg-[#9cc8e8]',
      items: [
        ...(queueFilter !== 'requests' ? orderItems(byOldest(progressOrders)) : []),
        ...(queueFilter !== 'orders' ? requestItems(byOldest(respondedRequests)) : []),
      ],
      empty: queueFilter === 'requests' ? t('pro3.pharm.noOpenRequests') : t('pro3.pharm.noOrdersToday'),
      viewAll: () => setView(queueFilter === 'requests' ? 'ph-requests' : 'ph-orders'),
    },
    ...(queueFilter === 'requests' ? [] : [{
      key: 'delivered',
      label: t('order.status.DELIVERED'),
      dotClass: 'bg-[#177245] dark:bg-[#8fbf7a]',
      items: orderItems(byNewest(deliveredOrders)),
      empty: t('pro3.pharm.noOrdersToday'),
      viewAll: () => setView('ph-orders'),
    }]),
  ]
  const boardEmpty = columns.every((c) => c.items.length === 0)

  // Silent-cap honesty (REAUDIT-2): the API caps requests at 50 and
  // orders at 100, and inventory can arrive shorter than the summary
  // total. When a list sits exactly at its cap the counts derived
  // from it are a floor, not a total — say so with "+" and a note
  // instead of letting the number lie.
  const requestsCapped = requests.length >= 50
  const ordersCapped = orders.length >= 100
  const inventoryCapped = dashboard.summary.totalSkus > dashboard.inventory.length
  const capped = requestsCapped || ordersCapped || inventoryCapped
  const waitingNames = [
    ...waitingOrders.map((o) => o.patient?.user?.name || t('pro3.pharm.patient')),
    ...waitingRequests.map((r) => r.patient?.user?.name || t('pro3.pharm.patient')),
  ]

  const orderStepPct = (status: string) =>
    status === 'DELIVERED' ? 100
    : status === 'READY_FOR_PICKUP' || status === 'OUT_FOR_DELIVERY' ? 85
    : status === 'PREPARING' ? 65
    : status === 'CONFIRMED' ? 50
    : status === 'PRESCRIPTION_VERIFICATION' || status === 'PHARMACY_RESPONDED' ? 35
    : 20
  const orderTagTone = (status: string) =>
    status === 'REQUESTED' ? 'gold' as const
    : ['CANCELLED', 'REJECTED', 'FAILED'].includes(status) ? 'rose' as const
    : ['PREPARING', 'OUT_FOR_DELIVERY', 'PRESCRIPTION_VERIFICATION'].includes(status) ? 'sky' as const
    : 'mint' as const

  const renderBoardCard = (item: BoardItem, i: number) => {
    if (item.kind === 'order') {
      const o = item.order
      const patientName = o.patient?.user?.name || t('pro3.pharm.patient')
      return (
        <div key={`o-${o.id}`} {...rise(i)}>
          <button
            type="button"
            onClick={() => setView('ph-order-detail', { id: o.id })}
            className="ph-card block min-h-12 w-full p-4 text-start outline-none transition-colors duration-150 hover:border-[#c9d8c6] hover:bg-[#fbfdf9] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]"
          >
            <span className="flex flex-wrap items-center gap-2">
              <TagPill tone={orderTagTone(o.status)}>{t(`order.status.${o.status}`) || o.status}</TagPill>
              <AgePill t={t} iso={o.createdAt} open={o.status === 'REQUESTED'} />
            </span>
            <span className="mt-3 block text-base font-semibold leading-snug text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream">
              {o.orderCode}
            </span>
            <span className="mt-0.5 block text-sm leading-relaxed text-sw-muted [overflow-wrap:anywhere]">
              {patientName} · {t('pro3.pharm.itemCount', { n: o.items?.length || 0 })} · {fmtTime(o.createdAt)}
            </span>
            <span className="mt-3 block">
              <ProgressTrack value={orderStepPct(o.status)} label={t(`order.status.${o.status}`) || o.status} />
            </span>
            <span className="mt-3 flex items-center gap-2.5">
              <span aria-hidden className="ph-avatar size-9 shrink-0 bg-sw-mint text-xs text-sw-forest dark:bg-white/10 dark:text-sw-lime">
                {initials(patientName)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-sw-muted">{patientName}</span>
              <span className="shrink-0 text-base font-bold tabular-nums text-sw-forest dark:text-sw-cream">
                {formatINR(o.totalAmount)}
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 text-sw-muted rtl:-scale-x-100" />
            </span>
          </button>
        </div>
      )
    }
    const r = item.request
    const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
    const patientName = r.patient?.user?.name || t('pro3.pharm.patient')
    return (
      <div key={`r-${r.id}`} {...rise(i)}>
        <button
          type="button"
          onClick={() => setView('ph-request-detail', { id: r.id })}
          className="ph-card block min-h-12 w-full p-4 text-start outline-none transition-colors duration-150 hover:border-[#c9d8c6] hover:bg-[#fbfdf9] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]"
        >
          <span className="flex flex-wrap items-center gap-2">
            <TagPill tone={alreadyResponded ? 'mint' : 'gold'}>
              {alreadyResponded ? t('phdash.responded') : t('phdash.respond')}
            </TagPill>
            <AgePill t={t} iso={r.createdAt} open={!alreadyResponded} />
          </span>
          <span className="mt-3 block text-base font-semibold leading-snug text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream">
            {r.medicineName}
          </span>
          <span className="mt-0.5 block text-sm leading-relaxed text-sw-muted [overflow-wrap:anywhere]">
            {t('pro3.pharm.qtyLabel', { n: r.quantity })} · {patientName} · {t('pro3.pharm.responseCount', { n: (r.responses || []).length })}
          </span>
          <span className="mt-3 flex items-center gap-2.5">
            <span aria-hidden className="ph-avatar size-9 shrink-0 bg-[#f6ead0] text-xs text-[#6e4f0e] dark:bg-white/10 dark:text-sw-lime">
              {initials(patientName)}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-sw-muted">{patientName}</span>
            <Megaphone aria-hidden className="size-5 shrink-0 text-sw-olive dark:text-sw-lime" />
            <ChevronRight aria-hidden className="size-5 shrink-0 text-sw-muted rtl:-scale-x-100" />
          </span>
        </button>
      </div>
    )
  }

  return (
    <div className="ph-canvas space-y-6 p-4 pb-28 text-sw-ink min-[600px]:p-6 min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.dashEyebrow')}
        title={t('phdash.title')}
        accent={t('pro3.pharm.dashAccent')}
        sub={
          <span className="flex flex-wrap items-center gap-2">
            <Store className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words font-semibold text-sw-forest dark:text-sw-cream">{dashboard.pharmacy.name}</span>
            {dashboard.pharmacy.rating > 0 ? (
              <span aria-label={t('pharmv6.dash.ratingAria', { n: dashboard.pharmacy.rating.toFixed(1) })}>
                <TagPill tone="gold" dot={false}>
                  <span aria-hidden>★</span> {dashboard.pharmacy.rating.toFixed(1)}
                </TagPill>
              </span>
            ) : null}
            <TagPill tone="mint">{t('pharmv2.live')}</TagPill>
          </span>
        }
        actions={
          <Button
            variant="outline"
            size="sm"
            className="rounded-full border-sw-hairline font-semibold shadow-none dark:border-[#1d453c]"
            onClick={loadAll}
            aria-label={t('common.refresh')}
            disabled={loading}
            aria-busy={loading || undefined}
          >
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      {partialError && (
        <p role="alert" className="rounded-[1.25rem] border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-semibold text-destructive">
          {t('fix3.partialLoad')} {partialError}
        </p>
      )}
      {quarantineCount > 0 && (
        <p role="alert" className="rounded-[1.25rem] border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-bold text-destructive">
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
            value={capped && waitingCount > 0 ? `${waitingCount}+` : waitingCount}
            sub={
              <span className="flex flex-wrap items-center gap-2.5">
                {waitingNames.length > 0 ? (
                  <AvatarStack names={waitingNames} onDark={waitingCount > 0} label={t('pharmv6.dash.queueLabel')} />
                ) : null}
                <span>
                  {waitingCount > 0
                    ? t('pharmv6.dash.oldestWaiting', { age: ageLabel(t, oldestWaitingIso) })
                    : t('pharmv6.dash.allClearHint')}
                </span>
              </span>
            }
            action={
              <Button size="sm" variant={waitingCount > 0 ? 'secondary' : 'outline'} className="rounded-full font-semibold shadow-none" onClick={() => setView(waitingOrders.length > 0 ? 'ph-orders' : 'ph-requests')}>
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
              <Button size="sm" variant="outline" className="rounded-full border-sw-hairline font-semibold shadow-none dark:border-[#1d453c]" onClick={() => setView('ph-earnings')}>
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
              />
              <dl className="min-w-[150px] flex-1 space-y-2 text-base">
                <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2 dark:border-[#1d453c]">
                  <dt className="text-sw-muted">{t('phdash.lowStock')}</dt>
                  <dd className={`text-xl font-bold tabular-nums ${lowStockItems.length > 0 ? 'text-destructive' : 'text-sw-forest dark:text-sw-cream'}`}>{lowStockItems.length}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2 dark:border-[#1d453c]">
                  <dt className="text-sw-muted">{t('phdash.nearExpiry')}</dt>
                  <dd className={`text-xl font-bold tabular-nums ${nearExpiryItems.length > 0 ? 'text-destructive' : 'text-sw-forest dark:text-sw-cream'}`}>{nearExpiryItems.length}</dd>
                </div>
                {expiredItems.length > 0 && (
                  <div className="flex items-baseline justify-between gap-3 border-b border-sw-hairline pb-2 dark:border-[#1d453c]">
                    <dt className="font-bold text-destructive">{t('fix3.expired')}</dt>
                    <dd className="text-xl font-bold tabular-nums text-destructive">{expiredItems.length}</dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-sw-muted">{t('phdash.customers')}</dt>
                  <dd className="text-xl font-bold tabular-nums text-sw-forest dark:text-sw-cream">{uniqueCustomers}</dd>
                </div>
              </dl>
            </div>
            <div className="mt-4">
              <ProgressTrack
                value={stockHealthPct}
                label={t('fix3.healthyShare', { n: healthySkus, total: totalSkus })}
                tone={stockHealthPct < 50 ? 'warn' : undefined}
              />
            </div>
          </SectionCard>
        </div>
      </div>

      {dashboard.pharmacy.ownerDoctorId && (
        <section className="ph-card p-5 sm:p-6">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h3 className="flex items-center gap-2 text-xl font-semibold tracking-[-0.01em] text-sw-forest dark:text-sw-cream">
                <Tag className="h-5 w-5 shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden />
                {t('pro3.pharm.tokenTitle')}
              </h3>
              <p className="mt-1 text-base text-sw-muted">{t('pro3.pharm.tokenHint')}</p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label className="ph-search flex min-h-12 min-w-0 flex-1 items-center gap-2 px-4 sm:max-w-[240px]">
                <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
                <input
                  placeholder={t('pro3.pharm.tokenPlaceholder')}
                  aria-label={t('pro3.pharm.tokenTitle')}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTokenLookup()}
                  enterKeyHint="search"
                  className="min-h-12 w-full min-w-0 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted dark:text-sw-cream"
                />
              </label>
              <Button className="rounded-full font-semibold shadow-none" onClick={handleTokenLookup} disabled={tokenLoading || !tokenInput.trim()} aria-busy={tokenLoading}>
                {tokenLoading ? <RefreshCw className="h-5 w-5 animate-spin" aria-hidden /> : <Search className="h-5 w-5" aria-hidden />}
                {t('pro3.pharm.tokenLookup')}
              </Button>
            </div>
          </div>
        </section>
      )}

      {/* Board toolbar: pill search, pill filters, emerald pill CTA */}
      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <TagPill tone="gold">{t('pro3.pharm.queueEyebrow')}</TagPill>
            <h2 className="mt-2 text-2xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest dark:text-sw-cream">
              {t('pro3.pharm.queueTitle')} <span className="text-sw-olive dark:text-sw-lime">{t('pro3.pharm.queueAccent')}</span>
            </h2>
          </div>
          <Button
            className="rounded-full font-semibold shadow-none"
            variant={waitingCount > 0 ? 'outline' : 'default'}
            onClick={() => setView('ph-inventory-add')}
          >
            <Plus className="h-5 w-5" aria-hidden />
            {t('phdash.addInventory')}
          </Button>
        </div>
        <div className="mt-4 flex flex-col gap-3 min-[1100px]:flex-row min-[1100px]:items-center">
          <label className="ph-search flex min-h-12 min-w-0 flex-1 items-center gap-2 px-4">
            <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
            <input
              value={boardQuery}
              onChange={(e) => setBoardQuery(e.target.value)}
              placeholder={t('fix3.searchOrders')}
              aria-label={t('common.search')}
              enterKeyHint="search"
              className="min-h-12 w-full min-w-0 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted dark:text-sw-cream"
            />
            {boardQuery ? (
              <button
                type="button"
                onClick={() => setBoardQuery('')}
                aria-label={t('common.close')}
                className="-me-2 flex size-12 shrink-0 items-center justify-center rounded-full text-sw-muted outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:bg-white/10"
              >
                <X className="h-5 w-5" aria-hidden />
              </button>
            ) : null}
          </label>
          <Segmented
            className="w-full min-[1100px]:w-auto min-[1100px]:min-w-[460px]"
            value={queueFilter}
            onChange={(v) => setQueueFilter(v as typeof queueFilter)}
            ariaLabel={t('pro3.pharm.queueTitle')}
            options={[
              { value: 'all', label: t('pro3.pharm.filterAll'), badge: capped && waitingCount > 0 ? `${waitingCount}+` : waitingCount },
              { value: 'orders', label: t('phdash.todaysOrders'), badge: todaysOrders.length },
              { value: 'requests', label: t('pro3.pharm.openRequests'), badge: requestsCapped && openRequests.length > 0 ? `${openRequests.length}+` : openRequests.length },
            ]}
          />
        </div>
        {capped && (
          <p className="mt-3 text-sm font-medium text-sw-muted">
            {requestsCapped && t('pub.dir.showing', { shown: requests.length, total: `${requests.length}+` })}
            {requestsCapped && (ordersCapped || inventoryCapped) ? ' · ' : ''}
            {ordersCapped && t('pub.dir.showing', { shown: orders.length, total: `${orders.length}+` })}
            {ordersCapped && inventoryCapped ? ' · ' : ''}
            {inventoryCapped && t('pub.dir.showing', { shown: dashboard.inventory.length, total: dashboard.summary.totalSkus })}
          </p>
        )}
      </div>

      {boardEmpty && q ? (
        <div className="ph-card p-5">
          <EmptyArt kind="search" title={t('pro3.pharm.tryDifferentSearch')} />
        </div>
      ) : (
        <div className={`grid items-start gap-4 md:grid-cols-2 ${columns.length === 3 ? 'xl:grid-cols-3' : ''}`}>
          {columns.map((col) => (
            <BoardColumn
              key={col.key}
              label={col.label}
              count={capped && col.key === 'waiting' && col.items.length > 0 ? `${col.items.length}+` : col.items.length}
              dotClass={col.dotClass}
              footer={col.items.length > 5 ? (
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-sw-muted">{t('fix3.moreCount', { n: col.items.length - 5 })}</span>
                  <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-sm font-semibold text-sw-forest dark:text-sw-cream" onClick={col.viewAll}>
                    {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
                  </Button>
                </span>
              ) : undefined}
            >
              {col.items.length === 0 ? (
                <p className="ph-card px-4 py-5 text-center text-base text-sw-muted">{col.empty}</p>
              ) : (
                col.items.slice(0, 5).map((item, i) => renderBoardCard(item, i))
              )}
            </BoardColumn>
          ))}
        </div>
      )}

      {queueFilter !== 'requests' && closedOrders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <TagPill tone="rose">{t('ph.closed')}</TagPill>
          {byNewest(closedOrders).slice(0, 5).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setView('ph-order-detail', { id: o.id })}
              className="inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-white px-4 text-sm font-semibold text-sw-forest outline-none transition-colors duration-150 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:border-[#1d453c] dark:bg-[#0e2f28] dark:text-sw-cream dark:hover:bg-white/10"
            >
              {o.orderCode}
              <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
            </button>
          ))}
          {closedOrders.length > 5 && (
            <span className="text-sm font-semibold text-sw-muted">{t('fix3.moreCount', { n: closedOrders.length - 5 })}</span>
          )}
        </div>
      )}

      {/* Licence after the queue it must never block (laptop shot: the
          form pushed Today's queue below the fold). */}
      <details className="ph-card px-5 py-2">
        <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-sw-forest dark:text-sw-cream">{t('fix3.licenceDetails')}</summary>
        <div className="pb-4 pt-2"><LicencePanel entityType="pharmacy" /></div>
      </details>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionCard
          title={t('phdash.lowStock')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-sm font-semibold text-sw-forest dark:text-sw-cream" onClick={() => setView('ph-inventory')}>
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
                  className="ph-card block w-full p-4 text-start outline-none transition-colors duration-150 hover:border-[#c9d8c6] hover:bg-[#fbfdf9] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-base font-semibold text-sw-forest [overflow-wrap:anywhere] dark:text-sw-cream">
                        <Pill className="h-4 w-4 shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden /> {inv.medicine.name}
                      </span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-sw-muted">
                        <AvailabilityPill status={inv.availabilityStatus} t={t} />
                        {inv.batchNumber ? t('pro3.pharm.batchLabel', { batch: inv.batchNumber }) : null}
                      </span>
                    </span>
                    <TagPill tone={inv.quantity === 0 ? 'rose' : 'gold'} dot={false} className="shrink-0 tabular-nums">
                      {t('pro3.pharm.leftCount', { n: inv.quantity })}
                    </TagPill>
                  </span>
                  <span className="mt-3 block">
                    <StockBar quantity={inv.quantity} threshold={LOW_STOCK_THRESHOLD} label={t('pro3.pharm.leftCount', { n: inv.quantity })} />
                  </span>
                </button>
              ))}
              {lowStockItems.length > 5 && (
                <p className="text-sm font-semibold text-sw-muted">{t('fix3.moreCount', { n: lowStockItems.length - 5 })}</p>
              )}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title={t('phdash.nearExpiry')}
          action={
            <Button variant="ghost" size="sm" className="min-h-12 rounded-full text-sm font-semibold text-sw-forest dark:text-sw-cream" onClick={() => setView('ph-inventory')}>
              {t('common.viewAll')} <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          }
        >
          {nearExpiryItems.length === 0 ? (
            <EmptyArt kind="calendar" title={t('pro3.pharm.noNearExpiry')} sub={t('pro3.pharm.noNearExpiryHint')} />
          ) : (
            <div className="space-y-3">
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
              {nearExpiryItems.length > 5 && (
                <p className="text-sm font-semibold text-sw-muted">{t('fix3.moreCount', { n: nearExpiryItems.length - 5 })}</p>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      {expiredItems.length > 0 && (
        <SectionCard title={t('fix3.expired')} eyebrow={t('phdash.inventory')}>
          <div className="space-y-3">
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
              <p className="text-sm font-semibold text-destructive">{t('fix3.moreCount', { n: expiredItems.length - 5 })}</p>
            )}
          </div>
        </SectionCard>
      )}

      {activity.length > 0 && (
        <SectionCard title={t('pharmv6.dash.activityTitle')} eyebrow={t('pharmv2.live')}>
          <ActivityFeed items={activity} />
        </SectionCard>
      )}

      <p className="flex items-center gap-1 text-sm text-sw-muted">
        {loadedAt ? <Freshness updatedAt={loadedAt} /> : null} • {t('pro3.pharm.dashLiveNote')}
      </p>

      {/* Token Result Dialog */}
      <Dialog open={!!tokenResult} onOpenChange={(open) => !open && setTokenResult(null)}>
        <DialogContent showCloseButton={false} className="max-w-md rounded-[1.25rem]">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
              {t('pro3.pharm.prescriptionNo', { token: tokenResult?.tokenNumber ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t('pro3.pharm.prescribedBy', { doctor: tokenResult?.doctorName || tokenResult?.doctor?.user?.name || '' })}
              {tokenResult?.patient?.user?.name ? (
                <span className="mt-1 block text-base font-bold text-sw-forest dark:text-sw-cream">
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
            <div className="rounded-[1.25rem] border border-sw-hairline bg-sw-sage p-4 dark:border-[#1d453c] dark:bg-[#0a2620]">
              <h4 className="mb-2 text-lg font-semibold text-sw-forest dark:text-sw-cream">{t('pro3.pharm.prescribedMedicines')}</h4>
              {tokenResult?.items?.length > 0 ? (
                <ul className="space-y-2 text-base text-sw-ink dark:text-sw-cream">
                  {tokenResult.items.map((item: any, idx: number) => (
                    <li key={idx} className="flex justify-between border-b border-sw-hairline pb-1 last:border-0 last:pb-0 dark:border-[#1d453c]">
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
              <div className="flex items-center justify-between rounded-[1.25rem] bg-sw-mint px-4 py-3 text-base text-sw-forest dark:bg-[#175040] dark:text-sw-cream">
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
            <Button variant="outline" className="rounded-full shadow-none" onClick={() => setTokenResult(null)} disabled={billing}>{t('pro3.pharm.close')}</Button>
            <Button className="rounded-full shadow-none" onClick={handleCreateBill} disabled={billing || !tokenResult?.items?.length} aria-busy={billing}>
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
