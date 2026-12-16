'use client'

import dynamic from 'next/dynamic'

const DeliveryColdChain = dynamic(() => import('./cold-chain').then(m => m.DeliveryColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ArrowLeft, Store, Truck, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, Phone, ShieldCheck, Navigation, Loader2, Banknote, Camera,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { toast } from 'sonner'
import { LedgerRow, StatusPill, cardClass, focusRing, pillOutlineClass } from './ui'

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
  otp: string | null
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
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const [order, setOrder] = React.useState<Order | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [otp, setOtp] = React.useState('')
  const [proofBusy, setProofBusy] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ order: Order }>(`/delivery/orders/${id}`)
      setOrder(data.order)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => { load() }, [load])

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
    if (!order) return
    setBusy(true)
    try {
      if (next === 'DELIVERED') {
        const trimmed = otp.trim()
        if (!trimmed) {
          toast.error(t('delivery.otpRequired'))
          setBusy(false)
          return
        }
        await api.post(`/delivery/orders/${order.id}/status`, { status: 'DELIVERED', otp: trimmed })
        toast.success(t('delivery.deliveredToast'))
      } else {
        await api.post(`/delivery/orders/${order.id}/status`, { status: next })
        toast.success(t(`delivery.status.${next}`) || next)
      }
      setOtp('')
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!id) {
    return (
      <DesignEmptyState
        icon={<Package />}
        title={t('pro3.del.noOrderSelected')}
        action={<ArrowButton onClick={() => setView('del-dashboard')}>{t('common.back')}</ArrowButton>}
      />
    )
  }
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
  if (!order || !order.delivery) {
    return (
      <DesignEmptyState
        icon={<Package />}
        title={t('delivery.notFound')}
        action={<ArrowButton onClick={() => setView('del-dashboard')}>{t('common.back')}</ArrowButton>}
      />
    )
  }

  const deliveryStatus = order.delivery.status
  const next = DELIVERY_NEXT[deliveryStatus]
  const isReadyForDelivery = next === 'DELIVERED'
  const isComplete = deliveryStatus === 'DELIVERED'

  // Stepper — only show steps at/after ACCEPTED.
  const currentStepIdx = DELIVERY_STEPS.indexOf(deliveryStatus)

  return (
    <div className="space-y-5 pb-6 text-sw-ink sm:space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setView('del-dashboard')}
          className={pillOutlineClass}
        >
          <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
        </button>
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

      {/* Header: order code + status + big ETA */}
      <section className="rounded-[2rem] bg-sw-forest p-5 text-sw-cream sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow tone="lime">{t('order.code')}</Eyebrow>
            <h1 className="mt-2 break-words text-4xl font-medium leading-[1.1] tracking-tight sm:text-5xl">
              {order.orderCode}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base text-sw-cream/80">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-5 w-5" aria-hidden />
                {new Date(order.createdAt).toLocaleString()}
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
            {order.delivery?.etaMinutes != null && (
              <div className="text-end">
                <p className="text-sm font-semibold text-sw-cream/70">{t('delivery.eta')}</p>
                <p className="text-5xl font-medium leading-none tabular-nums">
                  {order.delivery.etaMinutes}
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
        <ol className="mt-5 grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-6">
          {DELIVERY_STEPS.map((step, i) => {
            const isDone = i < currentStepIdx || isComplete
            const isCurrent = i === currentStepIdx && !isComplete
            return (
              <li
                key={step}
                aria-current={isCurrent ? 'step' : undefined}
                className="relative flex flex-col items-center gap-2 text-center"
              >
                {/* connector to the next step (hidden at row ends on phone) */}
                {i < DELIVERY_STEPS.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`absolute start-[calc(50%+1.25rem)] top-4 h-0.5 w-[calc(100%-2.5rem)] rounded-full ${
                      i % 3 === 2 ? 'hidden sm:block' : ''
                    } ${isDone ? 'bg-sw-olive' : 'bg-sw-hairline'}`}
                  />
                )}
                <span
                  aria-hidden="true"
                  className={`relative z-10 flex size-9 items-center justify-center rounded-full text-sm font-semibold tabular-nums ${
                    isDone
                      ? 'bg-sw-forest text-sw-lime'
                      : isCurrent
                        ? 'bg-sw-lime text-sw-forest ring-4 ring-sw-lime/40 motion-safe:animate-pulse-soft'
                        : 'bg-sw-sage text-sw-muted'
                  }`}
                >
                  {isDone ? <CheckCircle2 className="h-5 w-5" /> : i + 1}
                </span>
                <span
                  className={`text-sm leading-snug ${
                    isCurrent
                      ? 'font-semibold text-sw-forest'
                      : isDone
                        ? 'font-medium text-sw-ink'
                        : 'text-sw-muted'
                  }`}
                >
                  {t(`delivery.status.${step}`) || step}
                </span>
              </li>
            )
          })}
        </ol>
        {currentStepIdx === -1 && !isComplete && (
          <p className="mt-4 rounded-[1.25rem] bg-sw-sage px-4 py-3 text-base text-sw-forest">
            {t('pro3.del.assignedNote')}
          </p>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Pickup (pharmacy) */}
        <section className={cardClass} aria-label={t('delivery.pickupFrom')}>
          <Eyebrow>{t('delivery.pickupFrom')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest">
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
        </section>

        {/* Drop (patient) */}
        <section className={cardClass} aria-label={t('delivery.deliverTo')}>
          <Eyebrow>{t('delivery.deliverTo')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest">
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
              className={`mt-4 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-sw-forest px-6 text-lg font-semibold text-sw-cream transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-forest-deep sm:w-auto ${focusRing}`}
            >
              <Phone className="h-5 w-5" aria-hidden />
              {t('delivery.callPatient')} · {order.patient.user.phone}
            </a>
          )}
        </section>
      </div>

      {/* Route strip: pharmacy pincode → patient pincode (no fake map) */}
      <section className="rounded-[1.75rem] bg-sw-mint p-5 sm:p-6" aria-label={t('delivery.mapTitle')}>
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
            <p className="mt-2 text-sm font-semibold text-sw-muted">{t('delivery.pharmacyPin')}</p>
            <p className="text-xl font-semibold tabular-nums text-sw-forest">{order.pharmacy?.pincode || '—'}</p>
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
            <p className="mt-2 text-sm font-semibold text-sw-muted">{t('delivery.patientPin')}</p>
            <p className="text-xl font-semibold tabular-nums text-sw-forest">{order.deliveryPincode || '—'}</p>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-sw-muted">{t('delivery.mapDisclaimer')}</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Items ledger */}
        <section className={cardClass} aria-label={t('order.items')}>
          <Eyebrow>{t('order.items')}</Eyebrow>
          <div className="mt-3">
            {order.items.map((it) => (
              <div
                key={it.id}
                className="flex items-center justify-between gap-4 border-b border-sw-hairline py-3 last:border-b-0 last:pb-0 first:pt-0"
              >
                <span className="min-w-0">
                  <span className="block text-base font-semibold text-sw-ink">{it.medicineName}</span>
                  <span className="mt-1 inline-flex rounded-full bg-sw-sage px-2.5 py-0.5 text-sm font-semibold tabular-nums text-sw-forest">
                    {t('delivery.qty')} {it.quantity}
                  </span>
                </span>
                <span className="shrink-0 text-lg font-semibold tabular-nums text-sw-forest">
                  <Currency amount={it.price * it.quantity} />
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Payment ledger */}
        <section className={cardClass} aria-label={t('order.payment')}>
          <Eyebrow>{t('order.payment')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest">
            <CreditCard className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
            {order.payment
              ? order.payment.method === 'COD'
                ? t('delivery.cod')
                : t('delivery.upi')
              : t('order.payment')}
          </h2>
          {order.payment && (
            <div className="mt-3">
              <LedgerRow label={t('delivery.method')}>
                {order.payment.method === 'COD' ? t('delivery.cod') : t('delivery.upi')}
              </LedgerRow>
              <LedgerRow label={t('delivery.paymentStatus')}>
                <Sticker tone={order.payment.status === 'SUCCESS' ? 'lime' : 'sage'} className="px-3 py-1">
                  {t(`order.payment.${order.payment.status}`) || order.payment.status}
                </Sticker>
              </LedgerRow>
              <div className="flex items-end justify-between gap-4 pt-4">
                <span className="inline-flex items-center gap-2 text-base text-sw-muted">
                  <Banknote className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                  {t('delivery.amountToCollect')}
                </span>
                <span className="text-4xl font-medium leading-none tracking-tight tabular-nums text-sw-forest">
                  <Currency amount={order.totalAmount} />
                </span>
              </div>
              {order.payment.method === 'COD' && (
                <p className="mt-4 rounded-[1.25rem] bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-forest">
                  {t('delivery.codNote')}
                </p>
              )}
            </div>
          )}
          {!isComplete && (
            <p className="mt-4 flex items-start gap-2.5 text-base leading-relaxed text-sw-muted">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.del.otpDoorNote')}
            </p>
          )}
        </section>
      </div>

      {/* Action zone: sticky on phone so the primary CTA stays under the thumb */}
      <section
        className="sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-10 rounded-[1.75rem] border border-sw-hairline bg-sw-card/95 p-5 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] backdrop-blur sm:p-6 min-[600px]:bottom-4"
        aria-label={t('delivery.statusActions')}
      >
        <Eyebrow>{t('delivery.statusActions')}</Eyebrow>
        <div className="mt-4">
          {isComplete ? (
            <p className="flex items-center gap-2.5 rounded-[1.25rem] bg-sw-sage px-4 py-4 text-lg font-semibold text-sw-forest" role="status">
              <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden />
              {t('delivery.completeMsg')}
            </p>
          ) : (
            <>
              {isReadyForDelivery && (
                <div>
                  <Label htmlFor="otp" className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                    <ShieldCheck className="h-5 w-5 text-sw-olive" aria-hidden />
                    {t('delivery.otpVerifyLabel')}
                  </Label>
                  <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                    <Input
                      id="otp"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      placeholder={t('delivery.otpPlaceholder')}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                      className="min-h-14 flex-1 rounded-full border-sw-hairline bg-sw-cream px-6 text-center font-mono text-2xl font-semibold tracking-[0.35em] text-sw-forest"
                      autoComplete="one-time-code"
                      enterKeyHint="done"
                      aria-describedby="otp-hint"
                    />
                    <ArrowButton
                      variant="lime"
                      onClick={() => advance('DELIVERED')}
                      disabled={busy}
                      className="min-h-14 justify-between ps-6 text-lg sm:flex-1"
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
                  <p id="otp-hint" className="mt-3 text-sm leading-relaxed text-sw-muted">{t('delivery.otpInstructions')}</p>
                </div>
              )}

              {!isReadyForDelivery && next && (
                <ArrowButton
                  onClick={() => advance(next)}
                  disabled={busy}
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

      {['IN_TRANSIT', 'ARRIVED', 'DELIVERED'].includes(order.delivery?.status || '') && (
        <section className={cardClass} aria-label={t('pro3.del.proofPhotoLabel')}>
          <Label htmlFor="proof-photo" className="flex items-center gap-2 text-base font-semibold text-sw-forest">
            <Camera className="h-5 w-5 text-sw-olive" aria-hidden />
            {t('pro3.del.proofPhotoLabel')}
          </Label>
          <Input
            id="proof-photo"
            type="file"
            accept="image/*"
            capture="environment"
            className="mt-3 min-h-14 rounded-full border-sw-hairline bg-sw-cream px-5 py-2 text-base text-sw-ink file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-semibold file:text-sw-cream"
            disabled={proofBusy}
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              setProofBusy(true)
              try {
                const form = new FormData()
                form.append('file', file)
                const res = await fetch(`/api/v1/delivery/orders/${order.id}/proof-photo`, {
                  method: 'POST',
                  body: form,
                  credentials: 'same-origin',
                })
                const json = await res.json().catch(() => ({}))
                if (!res.ok || !json.success) throw new Error(json?.error?.message || t('pro3.del.uploadFailed'))
                toast.success(t('pro3.del.proofUploaded'))
              } catch (err: any) {
                toast.error(err.message)
              } finally {
                setProofBusy(false)
                e.target.value = ''
              }
            }}
          />
          <p className="mt-2.5 text-sm leading-relaxed text-sw-muted">
            {t('pro3.del.proofPhotoHint')}
          </p>
        </section>
      )}

    {order?.id ? <DeliveryColdChain orderId={order.id} /> : null}
    </div>
  )
}
