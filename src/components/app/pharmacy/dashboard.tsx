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
  RefreshCw, ChevronRight, Pill, Plus, X, Ellipsis, LayoutGrid, Star,
} from 'lucide-react'
import { ErrorState, StatusBadge, Currency, Freshness, AvailabilityPill } from '@/components/app/common/states'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Search, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { formatINR } from '@/lib/money'
import {
  ActivityFeed, AgePill, AvatarStack, BoardColumn, EmptyArt,
  ProgressTrack, RichRow, SectionCard, SkeletonRows,
  StockBar, TagPill, ageLabel, fmtTime,
  dailyBuckets, initials, rise, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { useInFlightGuard } from './pharmacy-utils'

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
  // Anonymized until the patient selects this pharmacy.
  patient?: { name: string } | null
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
  const guard = useInFlightGuard()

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
    if (!guard.acquire('token-lookup')) return
    setTokenLoading(true)
    try {
      // Token in POST body, never in the URL (logs/history).
      const res = await api.post<{ prescription: any }>('/pharmacy/token-lookup', { token: tokenInput.trim() })
      setTokenResult(res.prescription)
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setTokenLoading(false); guard.release('token-lookup')
    }
  }

  const handleCreateBill = async () => {
    if (!tokenResult?.id || billing) return
    if (!guard.acquire('create-bill')) return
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
      setBilling(false); guard.release('create-bill')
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
      sub: `${r.patient?.name || t('pro3.pharm.patient')} · ${t('pro3.pharm.qtyLabel', { n: r.quantity })}`,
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
    || (r.patient?.name || '').toLowerCase().includes(q)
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

  // Search covers the whole panel, not just today's board cards:
  // every loaded order/request, inventory medicines, and customers
  // (aggregated from orders + requests). Board filtering above is
  // unchanged; this panel is the cross-section result list.
  const searchOrders = q ? byNewest(orders.filter(matchOrder)) : []
  const searchRequests = q ? byNewest(requests.filter(matchRequest)) : []
  const searchInventory = q
    ? dashboard.inventory.filter((i) =>
        (i.medicine?.name || '').toLowerCase().includes(q)
        || (i.medicine?.genericName || '').toLowerCase().includes(q)
        || (i.medicine?.manufacturer || '').toLowerCase().includes(q)
        || (i.batchNumber || '').toLowerCase().includes(q))
    : []
  const searchCustomers = q
    ? Array.from(new Map(
        [...orders.map((o) => o.patient?.user?.name || ''), ...requests.map((r) => r.patient?.name || '')]
          .filter((name) => name && name.toLowerCase().includes(q))
          .map((name) => [name.toLowerCase(), name] as const),
      ).values())
    : []
  const searchTotal = searchOrders.length + searchRequests.length + searchInventory.length + searchCustomers.length

  // Silent-cap honesty (REAUDIT-2): the API caps requests at 50 and
  // orders at 100, and inventory can arrive shorter than the summary
  // total. When a list sits exactly at its cap the counts derived
  // from it are a floor, not a total — say so with "+" and a note
  // instead of letting the number lie.
  const requestsCapped = requests.length >= 50
  const ordersCapped = orders.length >= 100
  const inventoryCapped = (dashboard.summary?.totalSkus ?? dashboard.inventory.length) > dashboard.inventory.length
  const capped = requestsCapped || ordersCapped || inventoryCapped
  const waitingNames = [
    ...waitingOrders.map((o) => o.patient?.user?.name || t('pro3.pharm.patient')),
    ...waitingRequests.map((r) => r.patient?.name || t('pro3.pharm.patient')),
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

  // Reference card anatomy: pastel tags 11px + … top-right, title
  // 14 semibold, desc 12 grey, Progress label 11 + % right, 4px bar,
  // footer avatar 22 + counts right. Whole card is the tap target.
  const progressRow = (pct: number, label: string) => (
    <span className="mt-3 block">
      <span className="mb-1.5 flex items-center justify-between text-[12px] leading-none text-sw-muted">
        <span>{label}</span>
        <span className="tabular-nums">{pct}%</span>
      </span>
      <ProgressTrack value={pct} label={`${label} ${pct}%`} />
    </span>
  )
  const cardShell =
    'ph-card block w-full p-3.5 text-start outline-none transition-colors duration-150 hover:border-[#c9d8c6] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]'

  const renderBoardCard = (item: BoardItem, i: number) => {
    if (item.kind === 'order') {
      const o = item.order
      const patientName = o.patient?.user?.name || t('pro3.pharm.patient')
      const desc = (o.items || []).map((it) => `${it.medicineName} × ${it.quantity}`).join(' · ')
      return (
        <div key={`o-${o.id}`} {...rise(i)}>
          <button type="button" onClick={() => setView('ph-order-detail', { id: o.id })} className={cardShell}>
            <span className="flex items-center gap-1.5">
              <TagPill small tone={orderTagTone(o.status)}>{t(`order.status.${o.status}`) || o.status}</TagPill>
              <AgePill small t={t} iso={o.createdAt} open={o.status === 'REQUESTED'} />
              <Ellipsis aria-hidden className="ms-auto size-4 shrink-0 text-sw-muted/70" />
            </span>
            <span className="mt-2.5 block text-[14px] font-semibold leading-snug text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream">
              {o.orderCode}
            </span>
            <span className="mt-1 line-clamp-2 block text-[12px] leading-normal text-sw-muted [overflow-wrap:anywhere]">
              {desc || patientName}
            </span>
            {progressRow(orderStepPct(o.status), t(`order.status.${o.status}`) || o.status)}
            <span className="mt-3 flex items-center gap-2">
              <span aria-hidden className="ph-avatar size-[22px] shrink-0 bg-sw-mint text-[11px] text-sw-forest dark:bg-white/10 dark:text-sw-lime">
                {initials(patientName)}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-sw-muted">{patientName}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-sw-muted">
                {t('pro3.pharm.itemCount', { n: o.items?.length || 0 })} · {fmtTime(o.createdAt)}
              </span>
              <span className="shrink-0 text-[13px] font-semibold tabular-nums text-sw-ink dark:text-sw-cream">
                {formatINR(o.totalAmount)}
              </span>
            </span>
          </button>
        </div>
      )
    }
    const r = item.request
    const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
    const patientName = r.patient?.name || t('pro3.pharm.patient')
    return (
      <div key={`r-${r.id}`} {...rise(i)}>
        <button type="button" onClick={() => setView('ph-request-detail', { id: r.id })} className={cardShell}>
          <span className="flex items-center gap-1.5">
            <TagPill small tone={alreadyResponded ? 'mint' : 'gold'}>
              {alreadyResponded ? t('phdash.responded') : t('phdash.respond')}
            </TagPill>
            <AgePill small t={t} iso={r.createdAt} open={!alreadyResponded} />
            <Ellipsis aria-hidden className="ms-auto size-4 shrink-0 text-sw-muted/70" />
          </span>
          <span className="mt-2.5 block text-[14px] font-semibold leading-snug text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream">
            {r.medicineName}
          </span>
          <span className="mt-1 line-clamp-2 block text-[12px] leading-normal text-sw-muted [overflow-wrap:anywhere]">
            {r.notes || `${t('pro3.pharm.qtyLabel', { n: r.quantity })} · ${patientName}`}
          </span>
          {progressRow(alreadyResponded ? 50 : 20, alreadyResponded ? t('phdash.responded') : t('phdash.respond'))}
          <span className="mt-3 flex items-center gap-2">
            <span aria-hidden className="ph-avatar size-[22px] shrink-0 bg-[#f6ead0] text-[11px] text-[#6e4f0e] dark:bg-white/10 dark:text-sw-lime">
              {initials(patientName)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-sw-muted">{patientName}</span>
            <span className="flex shrink-0 items-center gap-1 text-[12px] tabular-nums text-sw-muted">
              <Megaphone aria-hidden className="size-3.5" />
              {t('pro3.pharm.responseCount', { n: (r.responses || []).length })}
            </span>
            <span className="shrink-0 text-[12px] tabular-nums text-sw-muted">
              {t('pro3.pharm.qtyLabel', { n: r.quantity })}
            </span>
          </span>
        </button>
      </div>
    )
  }

  const kpiCard = 'ph-card min-w-0 p-3.5'
  const kpiLabel = 'min-w-0 text-[12px] font-medium leading-[1.2] text-sw-muted'
  const kpiValue = 'mt-2 text-[22px] font-semibold leading-none tracking-[-0.01em] tabular-nums text-sw-ink dark:text-sw-cream'
  const kpiSub = 'mt-2 text-[12px] leading-normal text-sw-muted [overflow-wrap:anywhere]'
  const pillBtn =
    'ph-hit flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-medium leading-none text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/10 dark:text-sw-cream dark:shadow-none dark:hover:bg-white/15'

  return (
    <div className="ph-board -mx-4 -my-4 space-y-3 px-4 py-3 pb-24 text-sw-ink min-[600px]:-my-6 min-[600px]:px-5 min-[600px]:py-4 min-[600px]:pb-6">
      {/* Store meta line (no page heading in the reference) */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h1 className="min-w-0 truncate text-[15px] font-semibold text-sw-ink min-[600px]:text-[13px] dark:text-sw-cream">
          {dashboard.pharmacy.name}
        </h1>
        {dashboard.pharmacy.rating > 0 ? (
          <span aria-label={t('pharmv6.dash.ratingAria', { n: dashboard.pharmacy.rating.toFixed(1) })}>
            <TagPill small tone="gold" dot={false}>
              <Star aria-hidden className="size-[11px] fill-current" /> {dashboard.pharmacy.rating.toFixed(1)}
            </TagPill>
          </span>
        ) : null}
        <TagPill small tone="mint">{t('pharmv2.live')}</TagPill>
        <span className="ms-auto flex items-center gap-2">
          {loadedAt ? (
            <span className="hidden text-[12px] text-sw-muted min-[700px]:inline">
              <Freshness updatedAt={loadedAt} />
            </span>
          ) : null}
          <button type="button" className={pillBtn} onClick={loadAll} disabled={loading} aria-busy={loading || undefined}>
            <RefreshCw className={loading ? 'size-3.5 motion-safe:animate-spin' : 'size-3.5'} aria-hidden />
            {t('common.refresh')}
          </button>
        </span>
      </div>

      {partialError && (
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-[13px] font-medium text-destructive">
          {t('fix3.partialLoad')} {partialError}
        </p>
      )}
      {quarantineCount > 0 && (
        <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-[13px] font-semibold text-destructive">
          {t.plural('fix3.quarantineAlert', quarantineCount, { n: quarantineCount })}
        </p>
      )}

      {/* KPI info as compact board cards (waiting / sales / stock) */}
      <div className="grid grid-cols-2 gap-3 min-[1024px]:grid-cols-3">
        <div {...rise(0)} className={kpiCard}>
          <div className="flex items-center gap-2">
            <p className={kpiLabel}>{t('pharmv6.dash.queueLabel')}</p>
            <button
              type="button"
              onClick={() => setView(waitingOrders.length > 0 ? 'ph-orders' : 'ph-requests')}
              className="ph-hit-link relative ms-auto flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full text-[12px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream"
            >
              {t('common.viewAll')} <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </button>
          </div>
          <p className={kpiValue}>{capped && waitingCount > 0 ? `${waitingCount}+` : waitingCount}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {waitingNames.length > 0 ? (
              <AvatarStack size={22} names={waitingNames} label={t('pharmv6.dash.queueLabel')} />
            ) : null}
            <span className="text-[12px] leading-normal text-sw-muted">
              {waitingCount > 0
                ? t('pharmv6.dash.oldestWaiting', { age: ageLabel(t, oldestWaitingIso) })
                : t('pharmv6.dash.allClearHint')}
            </span>
          </div>
        </div>
        <div {...rise(1)} className={kpiCard}>
          <div className="flex items-center gap-2">
            <p className={kpiLabel}>{t('fix3.salesToday')}</p>
            <button
              type="button"
              onClick={() => setView('ph-earnings')}
              className="ph-hit-link relative ms-auto flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full text-[12px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream"
            >
              {t('phdash.earnings')} <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </button>
          </div>
          <p className={kpiValue}>{formatINR(todaysSales)}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {salesDeltaPct != null ? (
              <TagPill small tone={salesDeltaPct >= 0 ? 'mint' : 'rose'} dot={false}>
                {salesDeltaPct >= 0 ? '▲' : '▼'} {salesDeltaPct >= 0 ? '+' : ''}{salesDeltaPct}% {t('pharmv6.dash.vsYesterday')}
              </TagPill>
            ) : null}
            <span className="text-[12px] leading-normal text-sw-muted">
              {hasSales7 ? t('pharmv6.dash.salesTodayTrend') : t('pharmv6.dash.noSalesYet')}
            </span>
          </div>
        </div>
        <div {...rise(2)} className={`${kpiCard} col-span-2 min-[1024px]:col-span-1`}>
          <p className={kpiLabel}>{t('pharmv6.dash.stockHealth')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[12px] tabular-nums text-sw-muted">
            <span className="rounded-full bg-sw-sage px-2.5 py-1 dark:bg-white/10">{t('phdash.lowStock')} <strong className={lowStockItems.length > 0 ? 'font-semibold text-destructive' : 'font-semibold text-sw-ink dark:text-sw-cream'}>{lowStockItems.length}</strong></span>
            <span className="rounded-full bg-sw-sage px-2.5 py-1 dark:bg-white/10">{t('phdash.nearExpiry')} <strong className={nearExpiryItems.length > 0 ? 'font-semibold text-destructive' : 'font-semibold text-sw-ink dark:text-sw-cream'}>{nearExpiryItems.length}</strong></span>
            {expiredItems.length > 0 ? (
              <span className="rounded-full bg-sw-sage px-2.5 py-1 dark:bg-white/10">{t('fix3.expired')} <strong className="font-semibold text-destructive">{expiredItems.length}</strong></span>
            ) : null}
            <span className="rounded-full bg-sw-sage px-2.5 py-1 dark:bg-white/10">{t('phdash.customers')} <strong className="font-semibold text-sw-ink dark:text-sw-cream">{uniqueCustomers}</strong></span>
          </div>
          <p className={kpiValue}>{stockHealthPct}%</p>
          <div className="mt-2.5">
            <ProgressTrack
              value={stockHealthPct}
              label={t('fix3.healthyShare', { n: healthySkus, total: totalSkus })}
              tone={stockHealthPct < 50 ? 'warn' : undefined}
            />
          </div>
          <p className={kpiSub}>{t('fix3.healthyShare', { n: healthySkus, total: totalSkus })}</p>
        </div>
      </div>

      {dashboard.pharmacy.ownerDoctorId && (
        <section className="ph-card p-3.5">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h3 className="flex items-center gap-1.5 text-[14px] font-semibold text-sw-ink dark:text-sw-cream">
                <Tag className="size-4 shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden />
                {t('pro3.pharm.tokenTitle')}
              </h3>
              <p className="mt-0.5 text-[12px] text-sw-muted">{t('pro3.pharm.tokenHint')}</p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label className="ph-search ph-hit flex h-9 min-w-0 flex-1 items-center gap-2 px-3.5 sm:max-w-[240px]">
                <Search className="size-4 shrink-0 text-sw-muted" aria-hidden />
                <input
                  placeholder={t('pro3.pharm.tokenPlaceholder')}
                  aria-label={t('pro3.pharm.tokenTitle')}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTokenLookup()}
                  enterKeyHint="search"
                  className="h-9 w-full min-w-0 bg-transparent text-[13px] text-sw-ink outline-none placeholder:text-sw-muted dark:text-sw-cream"
                />
              </label>
              {/* bg-[var(--sw-forest)], not bg-sw-forest: the unlayered
                  .dark .bg-sw-forest flip would override dark:bg-sw-lime. */}
              <button
                type="button"
                onClick={handleTokenLookup}
                disabled={tokenLoading || !tokenInput.trim()}
                aria-busy={tokenLoading}
                className="ph-hit flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--sw-forest)] px-4 text-[13px] font-medium text-white outline-none transition-colors duration-150 hover:bg-[var(--sw-forest-soft)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 disabled:opacity-50 dark:bg-sw-lime dark:text-sw-forest"
              >
                {tokenLoading ? <RefreshCw className="size-3.5 animate-spin" aria-hidden /> : <Search className="size-3.5" aria-hidden />}
                {t('pro3.pharm.tokenLookup')}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Toolbar row 2: long pill search, pill filters, emerald CTA */}
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="ph-search ph-hit flex h-9 min-w-[200px] flex-[1.3] items-center gap-2 px-3.5 max-[699px]:basis-full">
            <Search className="size-4 shrink-0 text-sw-muted" aria-hidden />
            <input
              value={boardQuery}
              onChange={(e) => setBoardQuery(e.target.value)}
              placeholder={t('pharmv8.searchAll')}
              aria-label={t('common.search')}
              enterKeyHint="search"
              className="h-9 w-full min-w-0 bg-transparent text-[13px] text-sw-ink outline-none placeholder:text-sw-muted dark:text-sw-cream"
            />
            {boardQuery ? (
              <button
                type="button"
                onClick={() => setBoardQuery('')}
                aria-label={t('common.close')}
                className="ph-hit ph-hit-sm -me-1.5 flex size-7 shrink-0 items-center justify-center rounded-full text-sw-muted outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:bg-white/10"
              >
                <X className="size-4" aria-hidden />
              </button>
            ) : null}
          </label>
          <div role="radiogroup" aria-label={t('pro3.pharm.queueTitle')} className="flex flex-wrap items-center gap-2 max-[599px]:grid max-[599px]:w-full max-[599px]:grid-cols-3 max-[599px]:gap-1 max-[599px]:rounded-full max-[599px]:bg-white max-[599px]:p-1 max-[599px]:shadow-[0_1px_3px_rgb(11_59_54/0.08)] dark:max-[599px]:bg-white/10 dark:max-[599px]:shadow-none">
            {([
              { value: 'all', label: t('pro3.pharm.filterAll'), short: t('pro3.pharm.filterAll'), badge: capped && waitingCount > 0 ? `${waitingCount}+` : waitingCount, icon: LayoutGrid },
              { value: 'orders', label: t('phdash.todaysOrders'), short: t('nav.orders'), badge: todaysOrders.length, icon: ShoppingBag },
              { value: 'requests', label: t('pro3.pharm.openRequests'), short: t('nav.short.requests'), badge: requestsCapped && openRequests.length > 0 ? `${openRequests.length}+` : openRequests.length, icon: Megaphone },
            ] as const).map((option) => {
              const Icon = option.icon
              const selected = queueFilter === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setQueueFilter(option.value)}
                  className={
                    selected
                      // Mobile reel segmented: active filled emerald,
                      // white text. Laptop Dribbble: white pill + ring.
                      ? 'ph-hit flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold leading-none text-sw-ink shadow-[inset_0_0_0_1.5px_var(--sw-forest),0_1px_3px_rgb(11_59_54/0.08)] outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 max-[599px]:bg-sw-forest max-[599px]:px-2 max-[599px]:text-white max-[599px]:shadow-none dark:bg-white/10 dark:text-sw-cream dark:shadow-[inset_0_0_0_1.5px_var(--sw-lime)] dark:max-[599px]:bg-sw-lime dark:max-[599px]:text-sw-forest dark:max-[599px]:shadow-none'
                      : `${pillBtn} max-[599px]:justify-center max-[599px]:bg-transparent max-[599px]:px-2 max-[599px]:shadow-none dark:max-[599px]:bg-transparent`
                  }
                >
                  <Icon className="size-3.5 max-[599px]:hidden" aria-hidden />
                  <span className="whitespace-nowrap max-[599px]:hidden">{option.label}</span>
                  <span className="whitespace-nowrap min-[600px]:hidden">{option.short}</span>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sw-mint px-1 text-[11px] font-bold tabular-nums leading-none text-sw-forest dark:bg-white/10 dark:text-sw-cream">
                    {option.badge}
                  </span>
                </button>
              )
            })}
          </div>
          <button
            type="button"
            onClick={() => setView('ph-inventory-add')}
            className="ph-hit flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--sw-forest)] px-4 text-[13px] font-medium leading-none text-white outline-none transition-colors duration-150 hover:bg-[var(--sw-forest-soft)] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-sw-lime dark:text-sw-forest"
          >
            <Plus className="size-3.5" aria-hidden />
            {t('phdash.addInventory')}
          </button>
        </div>
        {capped && (
          <p className="mt-2 text-[12px] font-medium text-sw-muted">
            {requestsCapped && t('pub.dir.showing', { shown: requests.length, total: `${requests.length}+` })}
            {requestsCapped && (ordersCapped || inventoryCapped) ? ' · ' : ''}
            {ordersCapped && t('pub.dir.showing', { shown: orders.length, total: `${orders.length}+` })}
            {ordersCapped && inventoryCapped ? ' · ' : ''}
            {inventoryCapped && t('pub.dir.showing', { shown: dashboard.inventory.length, total: (dashboard.summary?.totalSkus ?? dashboard.inventory.length) })}
          </p>
        )}
      </div>

      {q && searchTotal > 0 && (
        <section aria-label={t('pharmv8.searchResults')} className="ph-card p-3.5">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-sw-ink dark:text-sw-cream">
            <Search className="size-4 shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden />
            {t('pharmv8.searchResults')}
            <span className="ph-listhead-count bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-cream">{searchTotal}</span>
          </h2>
          <div className="mt-2.5 grid items-start gap-3 min-[900px]:grid-cols-2">
            {searchOrders.length > 0 && (
              <div>
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-sw-muted">{t('nav.orders')} · {searchOrders.length}</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {searchOrders.slice(0, 5).map((o) => (
                    <li key={`so-${o.id}`}>
                      <button type="button" onClick={() => setView('ph-order-detail', { id: o.id })} className="flex w-full items-center justify-between gap-2 rounded-xl bg-sw-sage/60 px-3 py-2 text-start outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/5 dark:hover:bg-white/10">
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-sw-ink dark:text-sw-cream">{o.orderCode}</span>
                          <span className="block truncate text-[12px] text-sw-muted">{o.patient?.user?.name || t('pro3.pharm.patient')} · {(o.items || []).map((it) => it.medicineName).join(', ')}</span>
                        </span>
                        <span className="shrink-0 text-[12px] font-semibold tabular-nums text-sw-ink dark:text-sw-cream">{formatINR(o.totalAmount)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {searchRequests.length > 0 && (
              <div>
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-sw-muted">{t('pro3.pharm.openRequests')} · {searchRequests.length}</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {searchRequests.slice(0, 5).map((r) => (
                    <li key={`sr-${r.id}`}>
                      <button type="button" onClick={() => setView('ph-request-detail', { id: r.id })} className="flex w-full items-center justify-between gap-2 rounded-xl bg-sw-sage/60 px-3 py-2 text-start outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/5 dark:hover:bg-white/10">
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-sw-ink dark:text-sw-cream">{r.medicineName}</span>
                          <span className="block truncate text-[12px] text-sw-muted">{r.patient?.name || t('pro3.pharm.patient')} · {t('pro3.pharm.qtyLabel', { n: r.quantity })}</span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {searchInventory.length > 0 && (
              <div>
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-sw-muted">{t('phdash.inventory')} · {searchInventory.length}</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {searchInventory.slice(0, 5).map((inv) => (
                    <li key={`si-${inv.id}`}>
                      <button type="button" onClick={() => setView('ph-inventory')} className="flex w-full items-center justify-between gap-2 rounded-xl bg-sw-sage/60 px-3 py-2 text-start outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/5 dark:hover:bg-white/10">
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold text-sw-ink dark:text-sw-cream">{inv.medicine?.name ?? '—'}</span>
                          <span className="block truncate text-[12px] text-sw-muted">{inv.medicine?.genericName || inv.medicine?.manufacturer || ''}{inv.batchNumber ? ` · ${t('pro3.pharm.batchLabel', { batch: inv.batchNumber })}` : ''}</span>
                        </span>
                        <TagPill small tone={inv.quantity === 0 ? 'rose' : inv.quantity <= LOW_STOCK_THRESHOLD ? 'gold' : 'mint'} dot={false} className="shrink-0 tabular-nums">
                          {t('pro3.pharm.leftCount', { n: inv.quantity })}
                        </TagPill>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {searchCustomers.length > 0 && (
              <div>
                <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-sw-muted">{t('phdash.customers')} · {searchCustomers.length}</h3>
                <ul className="mt-1.5 space-y-1.5">
                  {searchCustomers.slice(0, 5).map((name) => (
                    <li key={`sc-${name}`}>
                      <button type="button" onClick={() => setView('ph-customers')} className="flex w-full items-center gap-2 rounded-xl bg-sw-sage/60 px-3 py-2 text-start outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/5 dark:hover:bg-white/10">
                        <span aria-hidden className="ph-avatar size-[22px] shrink-0 bg-sw-mint text-[11px] text-sw-forest dark:bg-white/10 dark:text-sw-lime">{initials(name)}</span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-sw-ink dark:text-sw-cream">{name}</span>
                        <ChevronRight className="size-4 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {boardEmpty && q && searchTotal === 0 ? (
        <div className="ph-card p-4">
          <EmptyArt kind="search" title={t('pro3.pharm.tryDifferentSearch')} />
        </div>
      ) : boardEmpty && q ? null : (
        <div className={`grid items-start gap-x-4 gap-y-6 min-[900px]:grid-cols-2 ${columns.length === 3 ? 'min-[1280px]:grid-cols-3' : ''}`}>
          {columns.map((col) => (
            <BoardColumn
              key={col.key}
              label={col.label}
              count={capped && col.key === 'waiting' && col.items.length > 0 ? `${col.items.length}+` : col.items.length}
              dotClass={col.dotClass}
              footer={col.items.length > 5 ? (
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-sw-muted">{t('fix3.moreCount', { n: col.items.length - 5 })}</span>
                  <button type="button" className="ph-hit-link relative flex items-center gap-0.5 rounded-full text-[12px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream" onClick={col.viewAll}>
                    {t('common.viewAll')} <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
                  </button>
                </span>
              ) : undefined}
            >
              {col.items.length === 0 ? (
                <p className="ph-card px-3.5 py-4 text-center text-[13px] text-sw-muted">{col.empty}</p>
              ) : (
                col.items.slice(0, 5).map((item, i) => renderBoardCard(item, i))
              )}
            </BoardColumn>
          ))}
        </div>
      )}

      {queueFilter !== 'requests' && closedOrders.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <TagPill small tone="rose">{t('ph.closed')}</TagPill>
          {byNewest(closedOrders).slice(0, 5).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setView('ph-order-detail', { id: o.id })}
              className="ph-hit inline-flex h-9 items-center gap-2 rounded-full bg-white px-3.5 text-[13px] font-medium text-sw-ink shadow-[0_1px_3px_rgb(11_59_54/0.08)] outline-none transition-colors duration-150 hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-white/10 dark:text-sw-cream dark:shadow-none dark:hover:bg-white/15"
            >
              {o.orderCode}
              <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
            </button>
          ))}
          {closedOrders.length > 5 && (
            <span className="text-[12px] font-medium text-sw-muted">{t('fix3.moreCount', { n: closedOrders.length - 5 })}</span>
          )}
        </div>
      )}

      {/* Licence after the queue it must never block. */}
      <details className="ph-card px-3.5 py-1">
        <summary className="ph-hit flex h-9 cursor-pointer items-center text-[13px] font-semibold text-sw-ink dark:text-sw-cream">{t('fix3.licenceDetails')}</summary>
        <div className="pb-3 pt-1"><LicencePanel entityType="pharmacy" /></div>
      </details>

      <div className="grid items-start gap-3 min-[1024px]:grid-cols-2">
        <SectionCard
          compact
          title={t('phdash.lowStock')}
          action={
            <button type="button" className="ph-hit-link relative flex items-center gap-0.5 rounded-full text-[12px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream" onClick={() => setView('ph-inventory')}>
              {t('common.viewAll')} <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </button>
          }
        >
          {lowStockItems.length === 0 ? (
            <EmptyArt kind="stock" title={t('pro3.pharm.noLowStock')} sub={t('pro3.pharm.noLowStockHint')} />
          ) : (
            <div className="space-y-2.5">
              {lowStockItems.slice(0, 5).map((inv, i) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setView('ph-inventory')}
                  {...rise(i)}
                  className="ph-card block w-full p-3 text-start outline-none transition-colors duration-150 hover:border-[#c9d8c6] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[14px] font-semibold text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream">
                        <Pill className="size-3.5 shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden /> {inv.medicine?.name ?? '—'}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-sw-muted">
                        <AvailabilityPill status={inv.availabilityStatus} t={t} />
                        {inv.batchNumber ? t('pro3.pharm.batchLabel', { batch: inv.batchNumber }) : null}
                      </span>
                    </span>
                    <TagPill small tone={inv.quantity === 0 ? 'rose' : 'gold'} dot={false} className="shrink-0 tabular-nums">
                      {t('pro3.pharm.leftCount', { n: inv.quantity })}
                    </TagPill>
                  </span>
                  <span className="mt-2.5 block">
                    <StockBar quantity={inv.quantity} threshold={LOW_STOCK_THRESHOLD} label={t('pro3.pharm.leftCount', { n: inv.quantity })} />
                  </span>
                </button>
              ))}
              {lowStockItems.length > 5 && (
                <p className="text-[12px] font-medium text-sw-muted">{t('fix3.moreCount', { n: lowStockItems.length - 5 })}</p>
              )}
            </div>
          )}
        </SectionCard>

        <SectionCard
          compact
          title={t('phdash.nearExpiry')}
          action={
            <button type="button" className="ph-hit-link relative flex items-center gap-0.5 rounded-full text-[12px] font-medium text-sw-muted outline-none hover:text-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:hover:text-sw-cream" onClick={() => setView('ph-inventory')}>
              {t('common.viewAll')} <ChevronRight className="size-3.5 rtl:-scale-x-100" aria-hidden />
            </button>
          }
        >
          {nearExpiryItems.length === 0 ? (
            <EmptyArt kind="calendar" title={t('pro3.pharm.noNearExpiry')} sub={t('pro3.pharm.noNearExpiryHint')} />
          ) : (
            <div className="space-y-2.5">
              {[...nearExpiryItems].sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate)).slice(0, 5).map((inv, i) => {
                const days = daysUntil(inv.expiryDate)
                return (
                  <div key={inv.id} {...rise(i)}>
                    <RichRow
                      compact
                      icon={<CalendarClock aria-hidden />}
                      title={inv.medicine?.name ?? '—'}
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
                <p className="text-[12px] font-medium text-sw-muted">{t('fix3.moreCount', { n: nearExpiryItems.length - 5 })}</p>
              )}
            </div>
          )}
        </SectionCard>
      </div>

      {expiredItems.length > 0 && (
        <SectionCard compact title={t('fix3.expired')} eyebrow={t('phdash.inventory')}>
          <div className="space-y-2.5">
            {[...expiredItems].sort((a, b) => daysUntil(a.expiryDate) - daysUntil(b.expiryDate)).slice(0, 5).map((inv, i) => (
              <div key={inv.id} {...rise(i)}>
                <RichRow
                  compact
                  icon={<CalendarClock aria-hidden />}
                  title={inv.medicine?.name ?? '—'}
                  sub={`${inv.batchNumber ? `${t('pro3.pharm.batchLabel', { batch: inv.batchNumber })} · ` : ''}${t('pro3.pharm.qtyLabel', { n: inv.quantity })}`}
                  status={t('fix3.expiredDaysAgo', { n: Math.abs(daysUntil(inv.expiryDate)) })}
                  statusTone="danger"
                  chevron
                  onClick={() => setView('ph-inventory')}
                />
              </div>
            ))}
            {expiredItems.length > 5 && (
              <p className="text-[12px] font-medium text-destructive">{t('fix3.moreCount', { n: expiredItems.length - 5 })}</p>
            )}
          </div>
        </SectionCard>
      )}

      {activity.length > 0 && (
        <SectionCard compact title={t('pharmv6.dash.activityTitle')} eyebrow={t('pharmv2.live')}>
          <ActivityFeed items={activity} />
        </SectionCard>
      )}

      <p className="flex items-center gap-1 text-[12px] text-sw-muted">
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
