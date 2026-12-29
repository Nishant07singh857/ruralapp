'use client'

import dynamic from 'next/dynamic'

const DeliveryColdChain = dynamic(() => import('./cold-chain').then(m => m.DeliveryColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { api } from '@/lib/api-client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ArrowLeft, Store, Truck, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, Phone, ShieldCheck, Navigation, Loader2, Banknote, Camera,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ErrorState as DesignErrorState } from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import {
  AgePill, EmptyArt, LedgerRow, OtpBoxes, RichRow, SkeletonRows, StatusPill,
  Timeline, cardClass, focusRing, pillOutlineClass, refreshPillClass, rise, safeNum, useInFlightGuard,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { fileProblem } from '@/components/app/common/validate'
import { useAppStore as useStoreForLang } from '@/store/app-store'
import { formatDateTime } from '@/lib/i18n'
import { BackButton } from '@/components/design/back-button'

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
  mrp: number | null
}

interface DeliveryRow {
  id: string
  status: string
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  updatedAt?: string
}

interface Payment {
  id: string
  amount: number
  method: string
  status: string
  transactionId: string | null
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

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  medicineTotal: number
  deliveryFee: number
  platformFee: number
  taxAmount: number
  totalAmount: number
  deliveryAddress: string | null
  deliveryPincode: string | null
  createdAt: string
  items: OrderItem[]
  pharmacy: Pharmacy
  patient: Patient | null
  payment: Payment | null
  delivery: DeliveryRow | null
  statusHistory: { id: string; status: string; notes: string | null; createdAt: string }[]
}

// Delivery-side status flow (matches API route's DELIVERY_FLOW).
const DELIVERY_NEXT: Record<string, string | null> = {
  ASSIGNED: 'ACCEPTED',
  ACCEPTED: 'AT_PHARMACY',
  AT_PHARMACY: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'ARRIVED',
  ARRIVED: 'DELIVERED',
  DELIVERED: null,
}

// Step order for the visual stepper.
const DELIVERY_STEPS = ['ACCEPTED', 'AT_PHARMACY', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED', 'DELIVERED']

export function DeliveryOrderDetail() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const [order, setOrder] = React.useState<Order | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [otp, setOtp] = React.useState('')
  const [proofBusy, setProofBusy] = React.useState(false)
  const [otpError, setOtpError] = React.useState<string | null>(null)
  const [failReason, setFailReason] = React.useState('')
  const [proofPreview, setProofPreview] = React.useState<string | null>(null)
  const lang = useStoreForLang((s) => s.lang)
  const guard = useInFlightGuard()
  const loadSeq = React.useRef(0)

  const load = React.useCallback(async (initial = false, manual = false) => {
    if (!id) return
    const seq = ++loadSeq.current
    if (initial) setLoading(true)
    if (manual) setRefreshing(true)
    try {
      const data = await api.get<{ order: Order }>(`/delivery/orders/${encodeURIComponent(id)}`)
      if (loadSeq.current !== seq) return
      setOrder(data.order ? { ...data.order, items: (data.order.items || []).filter(Boolean), statusHistory: (data.order.statusHistory || []).filter(Boolean) } : null)
      setError(null)
    } catch (e) {
      if (loadSeq.current !== seq) return
      setError(friendlyError(e))
      if (initial) toast.error(friendlyError(e))
    } finally {
      if (loadSeq.current === seq) { setLoading(false); setRefreshing(false) }
    }
  }, [id])

  React.useEffect(() => { load(true) }, [load])
  React.useEffect(() => () => { if (proofPreview) URL.revokeObjectURL(proofPreview) }, [proofPreview])

  // Live updates — the detail screen refreshes itself on socket events for this order.
  React.useEffect(() => {
    const handler = (e: any) => {
      if (e?.detail?.orderId === id) load()
    }
    window.addEventListener('swasth:order-status', handler)
    window.addEventListener('swasth:delivery-update', handler as EventListener)
    return () => {
      window.removeEventListener('swasth:order-status', handler)
      window.removeEventListener('swasth:delivery-update', handler as EventListener)
    }
  }, [load, id])

  const advance = async (next: string) => {
    if (!order || !guard.acquire('advance')) return
    try {
    if (next !== 'DELIVERED' && !await confirm(`${order.orderCode} — ${t(`delivery.action.${next}`) || t(`delivery.status.${next}`) || next}?`)) return
    setBusy(true)
    setOtpError(null)
    try {
      if (next === 'DELIVERED') {
        const trimmed = otp.trim()
        if (!trimmed) {
          toast.error(t('delivery.otpRequired'))
          setBusy(false)
          return
        }
        await api.post(`/delivery/orders/${encodeURIComponent(order.id)}/status`, { status: 'DELIVERED', otp: trimmed })
        toast.success(t('delivery.deliveredToast'))
      } else {
        await api.post(`/delivery/orders/${encodeURIComponent(order.id)}/status`, { status: next })
        toast.success(t(`delivery.status.${next}`) || next)
      }
      setOtp('')
      await load()
    } catch (e) {
      if (next === 'DELIVERED') setOtpError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
    } finally { guard.release('advance') }
  }

  if (!id) {
    return (
      <EmptyArt kind="delivery" title={t('pro3.del.noOrderSelected')}
        action={<BackButton onClick={() => setView('del-orders')}>{t('common.back')}</BackButton>} />
    )
  }
  if (loading) return <SkeletonRows label={t('common.loading')} />
  if (error && !order) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={() => void load(false, true)} disabled={refreshing} aria-busy={refreshing || undefined}>
            <RefreshCw className={refreshing ? 'h-5 w-5 motion-safe:animate-spin' : 'h-5 w-5'} aria-hidden /> {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }
  if (!order || !order.delivery) {
    return (
      <EmptyArt kind="delivery" title={t('delivery.notFound')}
        action={<BackButton onClick={() => setView('del-orders')}>{t('common.back')}</BackButton>} />
    )
  }

  const deliveryStatus = order.delivery.status
  const next = DELIVERY_NEXT[deliveryStatus]
  const isReadyForDelivery = next === 'DELIVERED'
  const isComplete = deliveryStatus === 'DELIVERED'

  // Stepper — only show steps at/after ACCEPTED.
  const currentStepIdx = DELIVERY_STEPS.indexOf(deliveryStatus)

  return (
    <div className="space-y-5 pb-20 text-sw-ink min-[600px]:space-y-8 min-[600px]:pb-8">
      {confirmDialog}
      {error && order ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-base font-semibold text-destructive">{error}</p>
          <button type="button" onClick={() => void load(false, true)} disabled={refreshing} aria-busy={refreshing || undefined} className={pillOutlineClass}>
            {refreshing ? <RefreshCw className="h-5 w-5 motion-safe:animate-spin" aria-hidden /> : null}
            {t('common.retry')}
          </button>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <BackButton onClick={() => setView('del-orders')}>{t('common.back')}</BackButton>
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

      {/* Header: order code + status + big ETA */}
      <section className="rounded-sheet bg-sw-forest p-4 text-sw-cream sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow tone="lime">{t('order.code')}</Eyebrow>
            <h1 className="mt-1.5 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-sw-cream sm:text-[2rem]">
              {order.orderCode}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base text-sw-cream/80">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-5 w-5" aria-hidden />
                {formatDateTime(lang, order.createdAt)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Store className="h-5 w-5" aria-hidden /> {order.pharmacy?.name}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Truck className="h-5 w-5" aria-hidden /> {t('order.fulfilment.DELIVERY')}
              </span>
            </p>
          </div>
          <div className="flex flex-col items-end gap-3">
            <StatusPill
              status={deliveryStatus}
              label={t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
            />
            {!isComplete && <AgePill t={t} iso={order.createdAt} dark />}
            {!isComplete && order.delivery?.etaMinutes != null && Number.isFinite(Number(order.delivery.etaMinutes)) && (
              <div className="text-end">
                <p className="text-sm font-bold text-sw-cream/85">{t('delivery.eta')}</p>
                <p className="text-[32px] font-bold leading-none tabular-nums">
                  {safeNum(order.delivery.etaMinutes)}
                  <span className="ms-1.5 text-xl text-sw-lime">{t('delivery.min')}</span>
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Stepper: wraps to fit the phone — never scrolls sideways */}
      <section className={cardClass} aria-label={t('pro3.del.deliveryProgress')}>
        <Eyebrow>{t('pro3.del.deliveryProgress')}</Eyebrow>
        <div className="mt-5">
          <Timeline
            steps={DELIVERY_STEPS.map((step, i) => ({
              label: t(`delivery.status.${step}`) || step,
              state: i < currentStepIdx || isComplete ? 'done' as const
                : i === currentStepIdx && !isComplete ? 'current' as const
                : 'upcoming' as const,
            }))}
          />
        </div>
        {currentStepIdx === -1 && !isComplete && (
          <p className="mt-4 rounded-card bg-sw-sage px-4 py-3 text-base text-sw-forest">
            {t('pro3.del.assignedNote')}
          </p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Pickup (pharmacy) */}
        <section className={cardClass} aria-label={t('delivery.pickupFrom')}>
          <Eyebrow>{t('delivery.pickupFrom')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
            <Store className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
            <span className="min-w-0">{order.pharmacy?.name}</span>
          </h2>
          <p className="mt-2 flex items-start gap-2 text-base leading-relaxed text-sw-muted">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <span>
              {order.pharmacy?.address}
              {order.pharmacy?.city ? `, ${order.pharmacy.city}` : ''}
              {order.pharmacy?.pincode ? ` — ${order.pharmacy.pincode}` : ''}
            </span>
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {order.pharmacy?.user?.phone && (
              <a href={`tel:${order.pharmacy.user.phone}`} className={`inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage ${focusRing}`}>
                <Phone className="h-5 w-5" aria-hidden /> {formatPhoneIN(order.pharmacy.user.phone)}
              </a>
            )}
            {(order.pharmacy?.address || order.pharmacy?.pincode) ? (
            <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.pharmacy?.address || ''} ${order.pharmacy?.city || ''} ${order.pharmacy?.pincode || ''}`)}`} className={`inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-5 text-base font-bold text-sw-cream ${focusRing}`}>
              <Navigation className="h-5 w-5" aria-hidden /> {t('delivery.mapTitle')}
            </a>
            ) : null}
          </div>
        </section>

        {/* Drop (patient) */}
        <section className={cardClass} aria-label={t('delivery.deliverTo')}>
          <Eyebrow>{t('delivery.deliverTo')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
            <Navigation className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
            <span className="min-w-0">{order.patient?.user?.name || t('delivery.patientPin')}</span>
          </h2>
          <p className="mt-2 flex items-start gap-2 text-base leading-relaxed text-sw-muted">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <span>
              {order.deliveryAddress || order.patient?.address || '—'}
              {order.deliveryPincode ? ` — ${order.deliveryPincode}` : ''}
            </span>
          </p>
          {order.patient?.user?.phone && (
            <a
              href={`tel:${order.patient.user.phone}`}
              aria-label={`${t('delivery.callPatient')} ${order.patient.user.phone}`}
              className={`mt-4 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-6 text-lg font-bold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage sm:w-auto ${focusRing}`}
            >
              <Phone className="h-5 w-5" aria-hidden />
              {t('delivery.callPatient')} · {formatPhoneIN(order.patient.user.phone)}
            </a>
          )}
          {(order.deliveryAddress || order.patient?.address || order.deliveryPincode) ? (
          <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${order.deliveryAddress || order.patient?.address || ''} ${order.deliveryPincode || ''}`)}`} className={`mt-4 ms-2 inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-sw-forest px-6 text-lg font-bold text-sw-cream ${focusRing}`}>
            <Navigation className="h-5 w-5" aria-hidden /> {t('delivery.mapTitle')}
          </a>
          ) : null}
        </section>
      </div>

      {/* Route strip: pharmacy pincode → patient pincode (no fake map) */}
      <section className="rounded-card bg-sw-mint p-5 sm:p-6" aria-label={t('delivery.mapTitle')}>
        <Eyebrow className="text-sw-forest">{t('delivery.mapTitle')}</Eyebrow>
        <div
          className="mt-4 flex items-center gap-3 sm:gap-5"
          role="img"
          aria-label={t('delivery.mapAriaLabel')}
        >
          <div className="min-w-0 text-center">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-sw-card text-sw-forest">
              <Store className="h-7 w-7" aria-hidden />
            </span>
            <p className="mt-2 text-sm font-bold text-sw-muted">{t('delivery.pharmacyPin')}</p>
            <p className="text-xl font-bold tabular-nums text-sw-forest">{order.pharmacy?.pincode || '—'}</p>
          </div>
          <div className="relative min-w-0 flex-1" aria-hidden="true">
            <div className="border-t-2 border-dashed border-sw-olive/50" />
            <span className="absolute left-1/2 top-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-sw-lime text-sw-forest rtl:-scale-x-100">
              <Truck className="h-6 w-6" />
            </span>
          </div>
          <div className="min-w-0 text-center">
            <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
              <Navigation className="h-7 w-7" aria-hidden />
            </span>
            <p className="mt-2 text-sm font-bold text-sw-muted">{t('delivery.patientPin')}</p>
            <p className="text-xl font-bold tabular-nums text-sw-forest">{order.deliveryPincode || '—'}</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-sw-muted">{t('delivery.mapDisclaimer')}</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Items ledger */}
        <section className={cardClass} aria-label={t('order.items')}>
          <Eyebrow>{t('order.items')}</Eyebrow>
          <div className="mt-3 space-y-2">
            {order.items.map((it, idx) => (
              <div key={it.id} {...rise(idx)}>
                <RichRow
                  icon={<Package className="h-5 w-5" aria-hidden />}
                  title={it.medicineName || '—'}
                  sub={`${t('delivery.qty')} ${safeNum(it.quantity)}`}
                  right={<span className="text-lg font-bold tabular-nums text-sw-forest">{formatINR(safeNum(it.price) * safeNum(it.quantity))}</span>}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Payment ledger */}
        <section className={cardClass} aria-label={t('order.payment')}>
          <Eyebrow>{t('order.payment')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-sw-forest">
            <CreditCard className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
            {order.payment
              ? order.payment.method === 'COD'
                ? t('delivery.cod')
                : order.payment.method
              : t('order.payment')}
          </h2>
          {order.payment && (
            <div className="mt-3">
              <LedgerRow label={t('delivery.method')}>
                {order.payment.method === 'COD' ? t('delivery.cod') : order.payment.method}
              </LedgerRow>
              <LedgerRow label={t('delivery.paymentStatus')}>
                <Sticker tone={order.payment.status === 'SUCCESS' ? 'lime' : 'sage'} className="px-3 py-1">
                  {t(`order.payment.${order.payment.status}`) || order.payment.status}
                </Sticker>
              </LedgerRow>
              <div className="flex items-end justify-between gap-4 pt-4">
                <span className="inline-flex items-center gap-2 text-base text-sw-muted">
                  <Banknote className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                  {order.payment.method === 'COD' && order.payment.status !== 'SUCCESS'
                    ? t('delivery.amountToCollect')
                    : t('delivery.paymentStatus')}
                </span>
                <span className="text-4xl font-bold leading-none tracking-tight tabular-nums text-sw-forest">
                  <Currency amount={order.payment.method === 'COD' && order.payment.status !== 'SUCCESS' ? safeNum(order.totalAmount) : 0} />
                </span>
              </div>
              {order.payment.method === 'COD' && order.payment.status !== 'SUCCESS' ? (
                <p className="mt-4 rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-forest">
                  {t('delivery.codNote')}
                </p>
              ) : order.payment.status === 'SUCCESS' ? (
                <p className="mt-4 rounded-card bg-sw-mint px-4 py-3 text-base font-bold leading-relaxed text-sw-forest">
                  {t('order.payment.SUCCESS')}
                </p>
              ) : (
                <p className="mt-4 rounded-card bg-sw-sage px-4 py-3 text-base font-bold leading-relaxed text-sw-forest">
                  {t(`order.payment.${order.payment.status}`) || order.payment.status}
                </p>
              )}
            </div>
          )}
          {!isComplete && (
            <p className="mt-4 flex items-start gap-2 text-base leading-relaxed text-sw-muted">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.del.otpDoorNote')}
            </p>
          )}
        </section>
      </div>

      {/* Action zone: sticky on phone so the primary CTA stays under the thumb */}
      <section
        className="sticky bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-10 ms-14 min-[600px]:ms-0 rounded-card border border-sw-hairline bg-sw-card/95 p-5 shadow-parcha sm:p-6 min-[600px]:bottom-4"
        aria-label={t('delivery.statusActions')}
      >
        <Eyebrow>{t('delivery.statusActions')}</Eyebrow>
        <div className="mt-4">
          {isComplete ? (
            <p className="flex items-center gap-2 rounded-card bg-sw-sage px-4 py-4 text-lg font-bold text-sw-forest" role="status">
              <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden />
              {t('delivery.completeMsg')}
            </p>
          ) : (
            <>
              {isReadyForDelivery && (
                <div>
                  {/* Showcase OTP handover: mint card + 4 boxes, confirm below */}
                  <div className="rounded-card bg-sw-mint p-4 sm:p-5">
                    <p className="flex items-center gap-2 text-base font-bold text-sw-forest">
                      <ShieldCheck className="h-5 w-5 text-sw-olive" aria-hidden />
                      {t('delivery.otpVerifyLabel')}
                    </p>
                    <p id="otp-hint" className="mt-1 text-sm leading-relaxed text-sw-muted">{t('delivery.otpInstructions')}</p>
                    <div className="mt-4">
                      <OtpBoxes
                        value={otp}
                        onChange={setOtp}
                        label={t('delivery.otpVerifyLabel')}
                        describedBy="otp-hint"
                        disabled={busy}
                      />
                      {otpError ? <p role="alert" className="mt-3 text-base font-bold text-destructive">{otpError}</p> : null}
                      <p aria-live="polite" className="mt-3 text-base font-semibold tabular-nums text-sw-forest">
                        {otp.length >= 4 ? t('delv6.otpReady') : t('delv6.otpProgress', { n: otp.length })}
                      </p>
                    </div>
                  </div>
                  <ArrowButton
                    variant="lime"
                    onClick={() => advance('DELIVERED')}
                    disabled={busy || otp.length < 4}
                    aria-busy={busy}
                    className="mt-3 min-h-14 w-full justify-between ps-6 text-lg"
                  >
                    <span className="inline-flex items-center gap-2">
                      {busy ? (
                        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                      ) : (
                        <CheckCircle2 className="h-5 w-5" aria-hidden />
                      )}
                      {t('delivery.verifyAndDeliver')}
                    </span>
                  </ArrowButton>
                </div>
              )}

              {!isReadyForDelivery && next && (
                <ArrowButton
                  onClick={() => advance(next)}
                  disabled={busy}
                  aria-busy={busy}
                  className="min-h-14 w-full justify-between ps-6 text-lg"
                >
                  <span className="inline-flex items-center gap-2">
                    {busy ? (
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                    ) : (
                      <Navigation className="h-5 w-5" aria-hidden />
                    )}
                    {t(`delivery.action.${next}`) || next}
                  </span>
                </ArrowButton>
              )}

              {!next && !isComplete && (
                <p className="text-base text-sw-muted">{t('delivery.noNext')}</p>
              )}
            </>
          )}
        </div>
      </section>

      {['IN_TRANSIT', 'ARRIVED'].includes(order.delivery?.status || '') && (
        <section className={cardClass} aria-label={t('pro3.del.proofPhotoLabel')}>
          <Label htmlFor="proof-photo" className="flex items-center gap-2 text-base font-bold text-sw-forest">
            <Camera className="h-5 w-5 text-sw-olive" aria-hidden />
            {t('pro3.del.proofPhotoLabel')}
          </Label>
          <Input
            id="proof-photo"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
            capture="environment"
            className="mt-3 min-h-14 rounded-2xl border-input bg-sw-cream px-5 py-2 text-base text-sw-ink file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-bold file:text-sw-cream"
            disabled={proofBusy}
            aria-busy={proofBusy}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              if (fileProblem(file, { kinds: ['image'] })) { toast.error(t('pro3.del.uploadFailed')); e.target.value = ''; return }
              if (!guard.acquire('proof')) { e.target.value = ''; return }
              if (!(await confirm(`${t('pro3.del.proofPhotoLabel')} — ${file.name}?`))) { guard.release('proof'); e.target.value = ''; return }
              setProofBusy(true)
              try {
                const form = new FormData()
                form.append('file', file)
                const res = await fetch(`/api/v1/delivery/orders/${encodeURIComponent(order.id)}/proof-photo`, {
                  method: 'POST',
                  body: form,
                  credentials: 'same-origin',
                })
                const json = await res.json().catch(() => ({}))
                if (!res.ok || !json.success) throw new Error(json?.error?.message || t('pro3.del.uploadFailed'))
                setProofPreview(URL.createObjectURL(file))
                toast.success(t('pro3.del.proofUploaded'))
              } catch (err: any) {
                toast.error(friendlyError(err))
              } finally {
                guard.release('proof')
                setProofBusy(false)
                e.target.value = ''
              }
            }}
          />
          {proofPreview ? (
            <img src={proofPreview} alt={t('pro3.del.proofPhotoLabel')} width={800} height={600} decoding="async" className="mt-3 aspect-[4/3] max-h-64 w-full rounded-card object-cover" />
          ) : null}
          <p className="mt-2 text-sm leading-relaxed text-sw-muted">
            {t('pro3.del.proofPhotoHint')}
          </p>
        </section>
      )}

      {['ASSIGNED','ACCEPTED','AT_PHARMACY'].includes(order.delivery?.status || order.status) ? (
        <section className={cardClass} aria-label={t('order.status.FAILED')}>
          <h2 className="text-lg font-semibold text-sw-forest">{t('order.status.FAILED')}</h2>
          <Label htmlFor="fail-reason" className="mt-3 block text-base font-bold text-sw-forest">{t('lab.cancelReason')}</Label>
          <input id="fail-reason" value={failReason} onChange={(e) => setFailReason(e.target.value)} placeholder={t('lab.cancelReason')} className="mt-2 min-h-12 w-full rounded-2xl border border-input bg-sw-card px-5 text-base text-sw-ink" />
          <button type="button" disabled={busy || failReason.trim().length < 3}
            onClick={async () => {
              if (!guard.acquire('fail')) return
              try {
                if (!await confirm(`${t('order.status.FAILED')}: ${order.orderCode}?`, { destructive: true })) return
                setBusy(true)
                await api.post(`/delivery/orders/${encodeURIComponent(order.id)}/status`, { status: 'FAILED', reason: failReason.trim() })
                toast.success(t('order.status.FAILED')); await load()
              } catch (e) { toast.error(friendlyError(e)) } finally { guard.release('fail'); setBusy(false) }
            }}
            className="mt-3 inline-flex min-h-12 items-center rounded-full border border-destructive/40 px-5 text-base font-bold text-destructive disabled:opacity-50">
            {t('order.status.FAILED')}
          </button>
        </section>
      ) : null}

      {(order.statusHistory?.length ?? 0) > 0 ? (
        <section className={cardClass} aria-label={t('admin.audit')}>
          <h2 className="text-lg font-semibold text-sw-forest">{t('admin.audit')}</h2>
          <ol className="mt-3 space-y-2">
            {order.statusHistory.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-3 text-base text-sw-muted">
                <span className="font-bold text-sw-forest">{t(`delivery.status.${h.status}`) || h.status}</span>
                <span>{formatDateTime(lang, h.createdAt)}</span>
                {h.notes ? <span>· {h.notes}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

    {order?.id ? <DeliveryColdChain orderId={order.id} /> : null}
    </div>
  )
}
