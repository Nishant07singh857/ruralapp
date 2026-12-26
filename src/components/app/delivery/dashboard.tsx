'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { api } from '@/lib/api-client'
import {
  Truck, Package, MapPin, Clock, RefreshCw, Loader2,
  CheckCircle2, Navigation, ShieldCheck, Phone, Store, ArrowRight,
} from 'lucide-react'
import { Currency, Freshness } from '@/components/app/common/states'
import { ErrorState as DesignErrorState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { toast } from 'sonner'
import { PartnerPanel } from './partner-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { ListToolbar } from '@/components/app/common/list-tools'
import { applyListFilter, statusOptions, type ListSort } from '@/lib/list-tools'
import {
  AgePill, EmptyArt, SkeletonRows, StatusPill, Timeline, cardClass,
  focusRing, pillOutlineClass, refreshPillClass, rise, safeNum, useInFlightGuard,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'


interface DeliveryRow {
  id: string
  status: string // ASSIGNED, ACCEPTED, AT_PHARMACY, PICKED_UP, IN_TRANSIT, ARRIVED, DELIVERED
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  updatedAt?: string
}

interface Pharmacy {
  id: string
  name: string
  address: string
  city: string | null
  pincode: string | null
  user?: { phone?: string | null } | null
}

interface Patient {
  user?: { name: string; phone?: string | null } | null
  address?: string | null
  pincode?: string | null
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
  deliveryAddress: string | null
  deliveryPincode: string | null
  createdAt: string
  updatedAt: string
  items: OrderItem[]
  pharmacy: Pharmacy
  patient: Patient | null
  delivery: DeliveryRow | null
}

// Delivery-side status flow (matches the API route's DELIVERY_FLOW).
const DELIVERY_NEXT: Record<string, string | null> = {
  ASSIGNED: 'ACCEPTED',
  ACCEPTED: 'AT_PHARMACY',
  AT_PHARMACY: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'ARRIVED',
  ARRIVED: 'DELIVERED',
  DELIVERED: null,
}

// Queue buckets behind the tappable action counts.
type QueueBucket = 'all' | 'pickup' | 'transit' | 'doorstep'
const BUCKET_STATUSES: Record<Exclude<QueueBucket, 'all'>, string[]> = {
  pickup: ['ASSIGNED', 'ACCEPTED', 'AT_PHARMACY'],
  transit: ['PICKED_UP', 'IN_TRANSIT'],
  doorstep: ['ARRIVED'],
}

// mode='orders' (/delivery/orders): sirf orders queue — apni heading,
// search/filter, list. Dashboard mode me uske upar queue hero counts
// aur neeche earnings/COD + AI panel bhi hain. Pehle /delivery/orders
// dashboard ki hi copy render karta tha (re-audit 2026-12-21).
export function DeliveryDashboard({ mode = 'dashboard' }: { mode?: 'dashboard' | 'orders' } = {}) {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const setView = useAppStore((s) => s.setView)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [refreshedAt, setRefreshedAt] = React.useState<string>(new Date().toISOString())
  const [busyOrderId, setBusyOrderId] = React.useState<string | null>(null)
  const [bucket, setBucket] = React.useState<QueueBucket>('all')
  const [listQuery, setListQuery] = React.useState('')
  const [listStatus, setListStatus] = React.useState('all')
  const [listSort, setListSort] = React.useState<ListSort>('oldest')
  const [, setMinuteTick] = React.useState(0)
  const [total, setTotal] = React.useState(0)
  const guard = useInFlightGuard()
  const loadSeq = React.useRef(0)


  const load = React.useCallback(async (initial = false, manual = false) => {
    const seq = ++loadSeq.current
    // Poll/refresh kabhi poori screen skeleton nahi banayega (audit P0):
    // sirf pehla load skeleton, baad me purani list wahi rehti hai.
    if (initial) setLoading(true)
    if (manual) setRefreshing(true)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/delivery/orders')
      if (loadSeq.current !== seq) return
      // Dedupe by id: a repeated row would render duplicate React keys.
      setOrders([...new Map((data.items || []).filter(Boolean).map((o) => [o.id, o])).values()])
      setTotal(safeNum(data.total))
      setRefreshedAt(new Date().toISOString())
      setError(null)
    } catch (e) {
      if (loadSeq.current !== seq) return
      setError(friendlyError(e))
      if (initial) toast.error(friendlyError(e))
    } finally {
      if (loadSeq.current === seq) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  React.useEffect(() => { load(true) }, [load])
  React.useEffect(() => {
    const id = setInterval(() => setMinuteTick((n) => n + 1), 60_000)
    return () => clearInterval(id)
  }, [])

  // Polling refresh — the delivery partner's dashboard may not be subscribed
  // to every order channel via socket, so a 30-second poll keeps the list fresh.
  React.useEffect(() => {
    const interval = setInterval(() => { if (!document.hidden) load() }, 30000)
    return () => clearInterval(interval)
  }, [load])

  // Live updates (best-effort — fires when this client receives an order or
  // delivery socket event, e.g. after opening the order detail screen which
  // subscribes to that order's channel).
  React.useEffect(() => {
    const handler = () => { load() }
    window.addEventListener('swasth:order-status', handler)
    window.addEventListener('swasth:delivery-update', handler as EventListener)
    return () => {
      window.removeEventListener('swasth:order-status', handler)
      window.removeEventListener('swasth:delivery-update', handler as EventListener)
    }
  }, [load])

  // Quick-action: advance one step in the delivery flow.
  const advance = async (order: Order) => {
    const current = order.delivery?.status || 'ASSIGNED'
    const next = DELIVERY_NEXT[current]
    if (!next || !guard.acquire(`adv:${order.id}`)) return
    try {
    if (next !== 'DELIVERED' && !await confirm(`${order.orderCode} — ${t(`delivery.action.${next}`) || next}?`)) return
    setBusyOrderId(order.id)
    try {
      // For DELIVERED the partner must enter OTP — route them to the detail screen.
      if (next === 'DELIVERED') {
        setView('del-order-detail', { id: order.id })
        toast.info(t('delivery.otpRequired'))
        return
      }
      await api.post(`/delivery/orders/${encodeURIComponent(order.id)}/status`, { status: next })
      toast.success(t(`delivery.status.${next}`) || next)
      await load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusyOrderId(null)
    }
    } finally { guard.release(`adv:${order.id}`) }
  }

  const listFiltered = applyListFilter(orders, { query: listQuery, status: listStatus, sort: listSort,
        text: (o) => `${o.orderCode} ${o.pharmacy?.name ?? ''} ${o.patient?.user?.name ?? ''} ${o.deliveryPincode ?? ''}`,
        statusOf: (o) => o.delivery?.status || 'ASSIGNED', dateOf: (o) => o.createdAt, nameOf: (o) => o.orderCode })

  const visibleOrders = bucket === 'all'
    ? listFiltered
    : listFiltered.filter((o) => BUCKET_STATUSES[bucket].includes(o.delivery?.status || 'ASSIGNED'))

  if (loading) return <SkeletonRows label={t('common.loading')} />
  if (error && orders.length === 0) {
    return (
      <DesignErrorState
        className="min-h-[55dvh] justify-center"
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={() => void load()}>
            <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  // Real counts from the assigned-orders list. Earnings/COD come from
  // the payout ledger via PartnerPanel — no mock numbers.
  // Active = sirf queue-bucket statuses. DELIVERED/terminal task active
  // count mein nahi aayega aur bucket counts (pickup+transit+doorstep)
  // hamesha active total se milenge (part C bug 4).
  const statusOf = (o: Order) => o.delivery?.status || 'ASSIGNED'
  const isActive = (o: Order) =>
    (Object.values(BUCKET_STATUSES) as string[][]).some((list) => list.includes(statusOf(o)))
  const activeCount = orders.filter(isActive).length
  const bucketCount = (b: Exclude<QueueBucket, 'all'>) =>
    orders.filter((o) => BUCKET_STATUSES[b].includes(statusOf(o))).length
  const pickupCount = bucketCount('pickup')
  const transitCount = bucketCount('transit')
  const doorstepCount = bucketCount('doorstep')

  const actionCounts: { key: QueueBucket; label: string; value: number; icon: typeof Package }[] = [
    { key: 'pickup', label: t('pro3.del.awaitingPickup'), value: pickupCount, icon: Store },
    { key: 'transit', label: t('delivery.inTransit'), value: transitCount, icon: Truck },
    { key: 'doorstep', label: t('pro3.del.atDoorstep'), value: doorstepCount, icon: Navigation },
  ]

  const isFiltered = bucket !== 'all' || listQuery.trim() !== '' || listStatus !== 'all'
  const clearFilters = () => { setBucket('all'); setListQuery(''); setListStatus('all') }

  return (
    // pb-20 on phone: last card clears the floating chat FAB (48px,
    // parked above the bottom nav) as well as the nav itself; the
    // shell already pads for the nav, this covers the FAB.
    <div className="space-y-5 pb-20 text-sw-ink min-[600px]:space-y-8 min-[600px]:pb-8">
      {confirmDialog}
      {mode === 'orders' ? (
        <section className="rounded-sheet bg-sw-mint p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <Eyebrow className="text-sw-forest">{t('delivery.dashboard')}</Eyebrow>
            <button
              type="button"
              onClick={() => void load(false, true)}
              disabled={refreshing}
              aria-busy={refreshing || undefined}
              aria-label={t('common.refresh')}
              className={refreshPillClass}
            >
              <RefreshCw className={refreshing ? 'h-5 w-5 motion-safe:animate-spin' : 'h-5 w-5 motion-safe:transition-transform motion-safe:group-active:rotate-180'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </button>
          </div>
          <h1 className="mt-3 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest dark:text-sw-cream min-[600px]:text-[2rem]">
            {t('nav.orders')}{' '}
            <span className="tabular-nums text-sw-olive dark:text-sw-lime">· {activeCount}</span>
          </h1>
          <p className="mt-2.5 max-w-2xl text-base leading-relaxed text-sw-muted min-[600px]:mt-3 min-[600px]:text-lg">
            {t('delivery.activeDeliveries')}
          </p>
        </section>
      ) : null}

      {/* Queue hero: today's work first, nothing else competing */}
      {mode === 'dashboard' ? (
      <section className="rounded-sheet bg-sw-mint p-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <Eyebrow className="text-sw-forest">{t('delivery.dashboard')}</Eyebrow>
          <button
            type="button"
            onClick={() => void load(false, true)}
            disabled={refreshing}
            aria-busy={refreshing || undefined}
            aria-label={t('common.refresh')}
            className={refreshPillClass}
          >
            <RefreshCw className={refreshing ? 'h-5 w-5 motion-safe:animate-spin' : 'h-5 w-5 motion-safe:transition-transform motion-safe:group-active:rotate-180'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </button>
        </div>
        <h1 className="mt-3 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-forest dark:text-sw-cream min-[600px]:text-[2rem]">
          <span className="tabular-nums">{activeCount}</span>{' '}
          <span className="text-sw-olive dark:text-sw-lime">{t(activeCount === 1 ? 'pro3.del.queueTitleOne' : 'pro3.del.queueTitle')}</span>
        </h1>
        <p className="mt-2.5 max-w-2xl text-base leading-relaxed text-sw-muted min-[600px]:mt-3 min-[600px]:text-lg">
          {t('delivery.dashboardSubtitle')}
        </p>

        {/* Tappable action counts — each one filters the queue below */}
        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3" role="group" aria-label={t('pro3.del.queueFilter')}>
          {actionCounts.map((c) => {
            const selected = bucket === c.key
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setBucket(selected ? 'all' : c.key)}
                className={`flex min-h-[5.5rem] min-w-0 flex-col items-start justify-between gap-2 rounded-card border p-2.5 text-start transition-[color,background-color,transform] motion-safe:active:scale-[0.98] min-[360px]:p-3 min-[600px]:min-h-24 min-[600px]:p-4 ${focusRing} ${
                  selected
                    ? 'border-transparent bg-sw-forest text-sw-cream'
                    : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage'
                }`}
              >
                <span className="flex w-full items-start justify-between gap-1">
                  <span className="text-[26px] font-bold leading-none tabular-nums min-[360px]:text-[30px]">{c.value}</span>
                  <c.icon className="hidden h-5 w-5 shrink-0 opacity-70 min-[360px]:block" aria-hidden />
                </span>
                <span className="min-w-0 break-words text-sm font-bold leading-tight min-[360px]:text-sm min-[360px]:leading-snug">{c.label}</span>
                <span aria-hidden className={`block h-1.5 w-full overflow-hidden rounded-full ${selected ? 'bg-sw-cream/20' : 'bg-sw-mint'}`}>
                  <span
                    className={`block h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${selected ? 'bg-sw-lime' : 'bg-sw-olive'}`}
                    style={{ width: `${activeCount > 0 ? Math.max(c.value > 0 ? 8 : 0, (c.value / activeCount) * 100) : 0}%` }}
                  />
                </span>
              </button>
            )
          })}
        </div>
        {bucket !== 'all' && (
          <button
            type="button"
            onClick={() => setBucket('all')}
            className={`mt-3 inline-flex min-h-12 items-center rounded-full bg-sw-card px-4 text-base font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage ${focusRing}`}
          >
            {t('pro3.del.showAllQueue', { count: activeCount })}
          </button>
        )}
      </section>
      ) : null}

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-base font-bold text-destructive">{error} · <Freshness updatedAt={refreshedAt} /></p>
          <button type="button" onClick={() => void load(false, true)} disabled={refreshing} className={pillOutlineClass}>{t('common.retry')}</button>
        </div>
      ) : null}
      {total > orders.length ? (
        <p className="text-sm font-semibold text-sw-muted">{`${orders.length} / ${total}`}</p>
      ) : null}
      {/* Phone: the shared ListToolbar wraps into three sparse rows and
          its long placeholder clips, pushing the queue below the fold.
          Compact it from here (search full row, status+sort side by
          side with stacked labels, count right) until ListToolbar
          itself is responsive; ≥600px restores its own flex layout.
          Short existing placeholder so the copy shows in full at
          320px in both languages. */}
      <div className="[&>div]:grid [&>div]:grid-cols-2 [&>div]:gap-x-3 [&>div]:gap-y-2.5 [&>div>label:first-child]:col-span-2 [&_input]:min-w-0 [&>div>label:nth-child(2)]:min-w-0 [&>div>label:nth-child(2)]:flex-col [&>div>label:nth-child(2)]:items-stretch [&>div>label:nth-child(3)]:min-w-0 [&>div>label:nth-child(3)]:flex-col [&>div>label:nth-child(3)]:items-stretch [&_select]:w-full [&_select]:min-w-0 [&>div>span]:col-span-2 [&>div>span]:text-end min-[600px]:[&>div]:flex min-[600px]:[&>div>label:nth-child(2)]:flex-row min-[600px]:[&>div>label:nth-child(2)]:items-center min-[600px]:[&>div>label:nth-child(3)]:flex-row min-[600px]:[&>div>label:nth-child(3)]:items-center min-[600px]:[&_select]:w-auto">
          <ListToolbar query={listQuery} onQuery={setListQuery} status={listStatus} onStatus={setListStatus}
            statuses={statusOptions(orders, (o) => o.delivery?.status || 'ASSIGNED')} sort={listSort} onSort={setListSort}
            count={visibleOrders.length} total={orders.length} placeholder={t('pro3.del.searchPlaceholderShort')} />
        </div>

      {/* Aaj ki delivery queue — centre of the screen */}
      <section aria-label={t('delivery.activeDeliveries')}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Eyebrow>{t('pro3.del.todaysQueue')}</Eyebrow>
            <h2 className="mt-1.5 text-2xl font-semibold tracking-tight text-sw-forest">
              {t('delivery.activeDeliveries')}
            </h2>
          </div>
          <Sticker tone="sage">{visibleOrders.filter((o) => (Object.values(BUCKET_STATUSES) as string[][]).some((list) => list.includes(o.delivery?.status || 'ASSIGNED'))).length} {t('delivery.active')}</Sticker>
        </div>

        {visibleOrders.length === 0 ? (
          <EmptyArt
            kind={orders.length > 0 ? 'search' : 'delivery'}
            title={orders.length > 0 ? t('pro3.del.noMatchTitle') : t('delivery.emptyTitle')}
            sub={
              orders.length === 0
                ? t('delivery.emptyMsg')
                : isFiltered && bucket !== 'all' && !listQuery.trim() && listStatus === 'all'
                  ? t('pro3.del.emptyBucket')
                  : t('pro3.del.noMatchBody')
            }
            action={
              orders.length === 0 ? (
                <ArrowButton onClick={() => void load()}>
                  <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
                </ArrowButton>
              ) : (
                <ArrowButton onClick={clearFilters}>
                  {t('pro3.del.showAllQueue', { count: activeCount })}
                </ArrowButton>
              )
            }
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {visibleOrders.map((o, idx) => {
              const deliveryStatus = o.delivery?.status || 'ASSIGNED'
              const next = DELIVERY_NEXT[deliveryStatus]
              const isBusy = busyOrderId === o.id
              const isNextUp = !!next && o.id === visibleOrders.find((x) => DELIVERY_NEXT[x.delivery?.status || 'ASSIGNED'])?.id
              const itemCount = (o.items ?? []).reduce((sum, it) => sum + Math.max(0, safeNum(it?.quantity)), 0)
              return (
                <article
                  key={o.id}
                  style={rise(idx).style}
                  className={`motion-safe:animate-slide-up-fade flex flex-col rounded-card border p-5 ${isNextUp ? 'sm:p-7' : ''} ${
                    isNextUp
                      ? 'border-transparent bg-sw-forest text-sw-cream'
                      : 'border-sw-hairline bg-sw-card'
                  }`}
                >
          <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setView('del-order-detail', { id: o.id })}
                      aria-label={`${t('common.viewDetails')} ${o.orderCode}`}
                      className={`min-w-0 flex-1 rounded-card text-start ${focusRing}`}
                    >
                      {isNextUp && (
                        <span className="mb-1.5 inline-flex rounded-full bg-sw-lime px-3 py-1 text-sm font-bold text-sw-forest">
                          {t('pro3.del.nextUp')}
                        </span>
                      )}
                      <span className={`block text-2xl font-bold tracking-tight [overflow-wrap:anywhere] ${isNextUp ? 'text-sw-cream' : 'text-sw-forest'}`}>
                        {o.orderCode}
                      </span>
                      <span className={`mt-1 block text-base ${isNextUp ? 'text-sw-cream/80' : 'text-sw-muted'}`}>
                        {t('pro3.del.itemsCount', { count: itemCount })} · <Currency amount={safeNum(o.totalAmount)} />
                      </span>
                    </button>
                    <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-2">
                      <StatusPill
                        status={deliveryStatus}
                        label={t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
                      />
                      {next ? <AgePill t={t} iso={o.createdAt} dark={isNextUp} /> : null}
                    </span>
                  </div>

                  {isNextUp && (
            <div className="mt-4 rounded-card bg-sw-card p-4 text-sw-ink">
                      <p className="mb-2 text-sm font-bold uppercase tracking-[0.08em] text-sw-olive">
                        {t('delv6.nextStop')}
                      </p>
                      <Timeline
                        steps={[
                          { label: t('pro3.del.awaitingPickup'), state: BUCKET_STATUSES.pickup.includes(deliveryStatus) ? 'current' : 'done' },
                          { label: t('delivery.inTransit'), state: BUCKET_STATUSES.transit.includes(deliveryStatus) ? 'current' : BUCKET_STATUSES.doorstep.includes(deliveryStatus) ? 'done' : 'upcoming' },
                          { label: t('pro3.del.atDoorstep'), state: BUCKET_STATUSES.doorstep.includes(deliveryStatus) ? 'current' : 'upcoming' },
                        ]}
                      />
                    </div>
                  )}

                  {/* Route ledger: pickup → drop */}
          <div className={`mt-4 space-y-2 border-t pt-4 text-base ${isNextUp ? 'border-sw-cream/20' : 'border-sw-hairline'}`}>
                    <p className="flex items-start gap-2">
                      <Store className={`mt-0.5 h-5 w-5 shrink-0 ${isNextUp ? 'text-sw-lime' : 'text-sw-olive'}`} aria-hidden />
                      <span className="min-w-0">
                        <span className={`block text-sm font-bold ${isNextUp ? 'text-sw-cream/85' : 'text-sw-muted'}`}>{t('delivery.pickupFrom')}</span>
                        <span className="block break-words font-bold">{o.pharmacy?.name || t('delivery.pharmacyPin')}</span>
                      </span>
                    </p>
                    <p className="flex items-start gap-2">
                      <MapPin className={`mt-0.5 h-5 w-5 shrink-0 ${isNextUp ? 'text-sw-lime' : 'text-sw-olive'}`} aria-hidden />
                      <span className="min-w-0">
                        <span className={`block text-sm font-bold ${isNextUp ? 'text-sw-cream/85' : 'text-sw-muted'}`}>{t('delivery.deliverTo')}</span>
                        <span className="block break-words font-bold">
                          {o.patient?.user?.name || t('delivery.patientPin')}
                        </span>
                        <span className={`block break-words leading-relaxed ${isNextUp ? 'text-sw-cream/80' : 'text-sw-muted'}`}>
                          {o.deliveryAddress || o.deliveryPincode || '—'}
                        </span>
                      </span>
                    </p>
                  </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-base font-bold tabular-nums ${
                      isNextUp ? 'bg-sw-cream/10 text-sw-cream' : 'bg-sw-sage text-sw-forest'
                    }`}>
                      <Clock className="h-5 w-5" aria-hidden />
                      {o.delivery?.etaMinutes != null && Number.isFinite(Number(o.delivery.etaMinutes))
                        ? `${Math.max(0, safeNum(o.delivery.etaMinutes) - Math.max(0, Math.floor((Date.now() - new Date(o.delivery.updatedAt ?? o.updatedAt).getTime()) / 60_000) || 0))} ${t('delivery.min')}`
                        : t('delivery.etaNA')}
                    </span>
                    {o.patient?.user?.phone && (
                      <a
                        href={`tel:${o.patient.user.phone}`}
                        aria-label={`${t('delivery.callPatient')} ${o.patient.user.phone}`}
                        className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 text-base font-bold transition-[color,background-color,transform] motion-safe:active:scale-[0.98] ${focusRing} ${
                          isNextUp
                            ? 'border-sw-cream/30 text-sw-cream hover:bg-sw-cream/10'
                            : 'border-sw-hairline text-sw-forest hover:bg-sw-sage'
                        }`}
                      >
                        <Phone className="h-5 w-5" aria-hidden /> <span className="tabular-nums">{formatPhoneIN(o.patient.user.phone)}</span>
                      </a>
                    )}
                  </div>

                  {/* One-hand primary action, full width at the card foot */}
          <div className="mt-auto flex flex-col gap-2 pt-5 min-[600px]:flex-row">
                    {next ? (
                      isNextUp ? (
                        <ArrowButton
                          variant="lime"
                          onClick={() => advance(o)}
                          disabled={isBusy}
                          aria-busy={isBusy}
                          className="min-h-14 flex-1 justify-between ps-6 text-lg"
                        >
                          <span className="inline-flex items-center gap-2">
                            {isBusy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                            {t(`delivery.action.${next}`) || next}
                          </span>
                        </ArrowButton>
                      ) : (
                        <button
                          type="button"
                          onClick={() => advance(o)}
                          disabled={isBusy}
                          aria-busy={isBusy}
                          className={`inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-sw-forest px-5 text-lg font-bold text-sw-cream transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-forest-deep disabled:opacity-50 ${focusRing}`}
                        >
                          {t(`delivery.action.${next}`) || next}
                          {isBusy
                            ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                            : <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />}
                        </button>
                      )
                    ) : (
                      <span className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-sw-sage px-5 text-lg font-bold text-sw-forest">
                        {deliveryStatus === 'DELIVERED' ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : null}
                        {t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setView('del-order-detail', { id: o.id })}
                      aria-label={`${t('common.viewDetails')} ${o.orderCode}`}
                      className={`inline-flex min-h-14 shrink-0 items-center justify-center rounded-full border px-5 text-base font-bold transition-[color,background-color,transform] motion-safe:active:scale-[0.98] ${focusRing} ${
                        isNextUp
                          ? 'border-sw-cream/30 text-sw-cream hover:bg-sw-cream/10'
                          : 'border-sw-hairline text-sw-forest hover:bg-sw-sage'
                      }`}
                    >
                      {t('common.viewDetails')}
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* Earnings, availability, COD — below the queue (dashboard only) */}
      {mode === 'dashboard' ? (
        <>
      <PartnerPanel />

      {/* OTP + freshness ledger note — rider-critical, before AI drafts */}
      <section className={cardClass} aria-label={t('delivery.otpReminder')}>
        <p className="flex items-start gap-2 text-base leading-relaxed text-sw-ink">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
          {t('delivery.otpReminder')}
        </p>
        <p className="mt-3 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
          <Freshness updatedAt={refreshedAt} /> · {t('delivery.liveNote')}
        </p>
      </section>

      <AiOpsPanel variant="delivery" />
        </>
      ) : null}
    </div>
  )
}
