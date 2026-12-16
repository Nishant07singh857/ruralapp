'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  Truck, Package, MapPin, Clock, RefreshCw,
  CheckCircle2, Navigation, ShieldCheck, Phone, Store, ArrowRight,
} from 'lucide-react'
import { Currency, Freshness } from '@/components/app/common/states'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { toast } from 'sonner'
import { PartnerPanel } from './partner-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { useUiMode, ProToolbar } from '@/components/app/common/pro-mode'
import { applyProFilter, statusOptions, type ProSort } from '@/lib/ui-mode'
import { StatusPill, cardClass, focusRing, pillOutlineClass } from './ui'


interface DeliveryRow {
  id: string
  status: string // ASSIGNED, ACCEPTED, AT_PHARMACY, PICKED_UP, IN_TRANSIT, ARRIVED, DELIVERED
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  otp: string | null
}

interface Pharmacy {
  id: string
  name: string
  address: string
  city: string | null
  pincode: string | null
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

export function DeliveryDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [refreshedAt, setRefreshedAt] = React.useState<string>(new Date().toISOString())
  const [busyOrderId, setBusyOrderId] = React.useState<string | null>(null)
  const [bucket, setBucket] = React.useState<QueueBucket>('all')
  const { isPro } = useUiMode()
  const [proQuery, setProQuery] = React.useState('')
  const [proStatus, setProStatus] = React.useState('all')
  const [proSort, setProSort] = React.useState<ProSort>('newest')


  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/delivery/orders')
      setOrders(data.items || [])
      setRefreshedAt(new Date().toISOString())
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Polling refresh — the delivery partner's dashboard may not be subscribed
  // to every order channel via socket, so a 30-second poll keeps the list fresh.
  React.useEffect(() => {
    const interval = setInterval(load, 30000)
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
    if (!next) return
    setBusyOrderId(order.id)
    try {
      // For DELIVERED the partner must enter OTP — route them to the detail screen.
      if (next === 'DELIVERED') {
        setView('del-order-detail', { id: order.id })
        toast.info(t('delivery.otpRequired'))
        return
      }
      await api.post(`/delivery/orders/${order.id}/status`, { status: next })
      toast.success(t(`delivery.status.${next}`) || next)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyOrderId(null)
    }
  }

  const proFiltered = isPro
    ? applyProFilter(orders, { query: proQuery, status: proStatus, sort: proSort,
        text: (o) => `${o.orderCode} ${o.pharmacy?.name ?? ''} ${o.patient?.user?.name ?? ''} ${o.deliveryPincode ?? ''}`,
        statusOf: (o) => o.delivery?.status || 'ASSIGNED', dateOf: (o) => o.createdAt, nameOf: (o) => o.orderCode })
    : orders

  const visibleOrders = bucket === 'all'
    ? proFiltered
    : proFiltered.filter((o) => BUCKET_STATUSES[bucket].includes(o.delivery?.status || 'ASSIGNED'))

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>
            <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  // Real counts from the assigned-orders list. Earnings/COD come from
  // the payout ledger via PartnerPanel — no mock numbers.
  const activeCount = orders.length
  const bucketCount = (b: Exclude<QueueBucket, 'all'>) =>
    orders.filter((o) => BUCKET_STATUSES[b].includes(o.delivery?.status || 'ASSIGNED')).length
  const pickupCount = bucketCount('pickup')
  const transitCount = bucketCount('transit')
  const doorstepCount = bucketCount('doorstep')

  const actionCounts: { key: QueueBucket; label: string; value: number; icon: typeof Package }[] = [
    { key: 'pickup', label: t('pro3.del.awaitingPickup'), value: pickupCount, icon: Store },
    { key: 'transit', label: t('delivery.inTransit'), value: transitCount, icon: Truck },
    { key: 'doorstep', label: t('pro3.del.atDoorstep'), value: doorstepCount, icon: Navigation },
  ]

  return (
    <div className="space-y-6 pb-6 text-sw-ink sm:space-y-8">
      {/* Queue hero: today's work first, nothing else competing */}
      <section className="rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <Eyebrow className="text-sw-forest">{t('delivery.dashboard')}</Eyebrow>
          <button
            type="button"
            onClick={load}
            aria-label={t('common.refresh')}
            className={`${pillOutlineClass} group min-w-12`}
          >
            <RefreshCw className="h-5 w-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </button>
        </div>
        <h1 className="mt-3 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
          <span className="tabular-nums">{activeCount}</span>{' '}
          <span className="text-sw-forest underline decoration-sw-lime decoration-[0.14em] underline-offset-8">{t('pro3.del.queueTitle')}</span>
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">
          {t('delivery.dashboardSubtitle')}
        </p>

        {/* Tappable action counts — each one filters the queue below */}
        <div className="mt-6 grid grid-cols-3 gap-2.5 sm:gap-3" role="group" aria-label={t('pro3.del.queueFilter')}>
          {actionCounts.map((c) => {
            const selected = bucket === c.key
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setBucket(selected ? 'all' : c.key)}
                className={`flex min-h-24 min-w-0 flex-col items-start justify-between gap-2 rounded-[1.25rem] border p-3 text-start transition-[color,background-color,transform] motion-safe:active:scale-[0.98] min-[600px]:p-4 ${focusRing} ${
                  selected
                    ? 'border-transparent bg-sw-forest text-sw-cream'
                    : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage'
                }`}
              >
                <span className="flex w-full items-start justify-between gap-1">
                  <span className="text-4xl font-medium leading-none tabular-nums">{c.value}</span>
                  <c.icon className="h-5 w-5 shrink-0 opacity-70" aria-hidden />
                </span>
                <span className="text-sm font-semibold leading-snug">{c.label}</span>
              </button>
            )
          })}
        </div>
        {bucket !== 'all' && (
          <button
            type="button"
            onClick={() => setBucket('all')}
            className={`mt-3 inline-flex min-h-12 items-center rounded-full bg-sw-card px-4 text-base font-semibold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage ${focusRing}`}
          >
            {t('pro3.del.showAllQueue', { count: activeCount })}
          </button>
        )}
      </section>

      {isPro && <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(orders, (o) => o.delivery?.status || 'ASSIGNED')} sort={proSort} onSort={setProSort}
        count={visibleOrders.length} total={orders.length} placeholder={t('pro3.del.searchPlaceholder')} />}

      {/* Aaj ki delivery queue — centre of the screen */}
      <section aria-label={t('delivery.activeDeliveries')}>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Eyebrow>{t('pro3.del.todaysQueue')}</Eyebrow>
            <h2 className="mt-1.5 text-2xl font-medium tracking-tight text-sw-forest sm:text-3xl">
              {t('delivery.activeDeliveries')}
            </h2>
          </div>
          <Sticker tone="sage">{visibleOrders.length} {t('delivery.active')}</Sticker>
        </div>

        {visibleOrders.length === 0 ? (
          <DesignEmptyState
            icon={<Truck />}
            title={t('delivery.emptyTitle')}
            description={bucket === 'all' ? t('delivery.emptyMsg') : t('pro3.del.emptyBucket')}
            action={
              bucket === 'all' ? (
                <ArrowButton onClick={load}>
                  <RefreshCw className="h-5 w-5" aria-hidden /> {t('common.retry')}
                </ArrowButton>
              ) : (
                <ArrowButton onClick={() => setBucket('all')}>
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
              const isNextUp = idx === 0 && !!next
              const itemCount = o.items?.length || 0
              return (
                <article
                  key={o.id}
                  className={`flex flex-col rounded-[1.75rem] border p-5 ${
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
                      className={`min-w-0 flex-1 rounded-2xl text-start ${focusRing}`}
                    >
                      {isNextUp && (
                        <span className="mb-1.5 inline-flex rounded-full bg-sw-lime px-3 py-1 text-sm font-semibold text-sw-forest">
                          {t('pro3.del.nextUp')}
                        </span>
                      )}
                      <span className={`block truncate text-2xl font-semibold tracking-tight ${isNextUp ? 'text-sw-cream' : 'text-sw-forest'}`}>
                        {o.orderCode}
                      </span>
                      <span className={`mt-1 block text-base ${isNextUp ? 'text-sw-cream/80' : 'text-sw-muted'}`}>
                        {t('pro3.del.itemsCount', { count: itemCount })} · <Currency amount={o.totalAmount} />
                      </span>
                    </button>
                    <StatusPill
                      status={deliveryStatus}
                      label={t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
                    />
                  </div>

                  {/* Route ledger: pickup → drop */}
                  <div className={`mt-4 space-y-2.5 border-t pt-4 text-base ${isNextUp ? 'border-sw-cream/20' : 'border-sw-hairline'}`}>
                    <p className="flex items-start gap-2.5">
                      <Store className={`mt-0.5 h-5 w-5 shrink-0 ${isNextUp ? 'text-sw-lime' : 'text-sw-olive'}`} aria-hidden />
                      <span className="min-w-0">
                        <span className={`block text-sm font-semibold ${isNextUp ? 'text-sw-cream/70' : 'text-sw-muted'}`}>{t('delivery.pickupFrom')}</span>
                        <span className="block truncate font-semibold">{o.pharmacy?.name || t('delivery.pharmacyPin')}</span>
                      </span>
                    </p>
                    <p className="flex items-start gap-2.5">
                      <MapPin className={`mt-0.5 h-5 w-5 shrink-0 ${isNextUp ? 'text-sw-lime' : 'text-sw-olive'}`} aria-hidden />
                      <span className="min-w-0">
                        <span className={`block text-sm font-semibold ${isNextUp ? 'text-sw-cream/70' : 'text-sw-muted'}`}>{t('delivery.deliverTo')}</span>
                        <span className="block font-semibold">
                          {o.patient?.user?.name || t('delivery.patientPin')}
                        </span>
                        <span className={`block leading-relaxed ${isNextUp ? 'text-sw-cream/80' : 'text-sw-muted'}`}>
                          {o.deliveryAddress || o.deliveryPincode || '—'}
                        </span>
                      </span>
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-base font-semibold tabular-nums ${
                      isNextUp ? 'bg-sw-cream/10 text-sw-cream' : 'bg-sw-sage text-sw-forest'
                    }`}>
                      <Clock className="h-5 w-5" aria-hidden />
                      {o.delivery?.etaMinutes != null
                        ? `${o.delivery.etaMinutes} ${t('delivery.min')}`
                        : t('delivery.etaNA')}
                    </span>
                    {o.patient?.user?.phone && (
                      <a
                        href={`tel:${o.patient.user.phone}`}
                        aria-label={`${t('delivery.callPatient')} ${o.patient.user.phone}`}
                        className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 text-base font-semibold transition-[color,background-color,transform] motion-safe:active:scale-[0.98] ${focusRing} ${
                          isNextUp
                            ? 'border-sw-cream/30 text-sw-cream hover:bg-sw-cream/10'
                            : 'border-sw-hairline text-sw-forest hover:bg-sw-sage'
                        }`}
                      >
                        <Phone className="h-5 w-5" aria-hidden /> <span className="tabular-nums">{o.patient.user.phone}</span>
                      </a>
                    )}
                  </div>

                  {/* One-hand primary action, full width at the card foot */}
                  <div className="mt-auto flex flex-col gap-2.5 pt-5 min-[600px]:flex-row">
                    {next ? (
                      isNextUp ? (
                        <ArrowButton
                          variant="lime"
                          onClick={() => advance(o)}
                          disabled={isBusy}
                          className="min-h-14 flex-1 justify-between ps-6 text-lg"
                        >
                          {t(`delivery.action.${next}`) || next}
                        </ArrowButton>
                      ) : (
                        <button
                          type="button"
                          onClick={() => advance(o)}
                          disabled={isBusy}
                          className={`inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-sw-forest px-5 text-lg font-semibold text-sw-cream transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-forest-deep disabled:opacity-50 ${focusRing}`}
                        >
                          {t(`delivery.action.${next}`) || next}
                          <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
                        </button>
                      )
                    ) : (
                      <span className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full bg-sw-sage px-5 text-lg font-semibold text-sw-forest">
                        <CheckCircle2 className="h-5 w-5" aria-hidden /> {t('delivery.status.DELIVERED')}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setView('del-order-detail', { id: o.id })}
                      aria-label={`${t('common.viewDetails')} ${o.orderCode}`}
                      className={`inline-flex min-h-14 shrink-0 items-center justify-center rounded-full border px-5 text-base font-semibold transition-[color,background-color,transform] motion-safe:active:scale-[0.98] ${focusRing} ${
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

      {/* Availability, earnings, COD — below the queue */}
      <PartnerPanel />

      <AiOpsPanel variant="delivery" />

      {/* OTP + freshness ledger note */}
      <section className={cardClass} aria-label={t('delivery.otpReminder')}>
        <p className="flex items-start gap-2.5 text-base leading-relaxed text-sw-ink">
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
          {t('delivery.otpReminder')}
        </p>
        <p className="mt-3 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
          <Freshness updatedAt={refreshedAt} /> · {t('delivery.liveNote')}
        </p>
      </section>
    </div>
  )
}
