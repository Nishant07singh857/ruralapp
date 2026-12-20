'use client'

import dynamic from 'next/dynamic'

const DeliveryColdChain = dynamic(() => import('./cold-chain').then(m => m.DeliveryColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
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
  Timeline, cardClass, focusRing, pillOutlineClass, refreshPillClass, rise,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'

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
      setError(friendlyError(e))
      toast.error(friendlyError(e))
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
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  if (!id) {
    return (
      <EmptyArt kind="delivery" title={t('pro3.del.noOrderSelected')}
        action={<ArrowButton onClick={() => setView('del-dashboard')}>{t('common.back')}</ArrowButton>} />
    )
  }
  if (loading) return <SkeletonRows label={t('common.loading')} />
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
      <EmptyArt kind="delivery" title={t('delivery.notFound')}
        action={<ArrowButton onClick={() => setView('del-dashboard')}>{t('common.back')}</ArrowButton>} />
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
          className={refreshPillClass}
        >
          <RefreshCw className="h-5 w-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </button>
      </div>

      {/* Header: order code + status + big ETA */}
      <section className="rounded-sheet bg-sw-forest p-4 text-sw-cream sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow tone="lime">{t('order.code')}</Eyebrow>
            <h1 className="mt-1.5 break-words text-2xl font-medium leading-[1.15] tracking-tight sm:text-[30px]">
              {order.orderCode}
            </h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-base text-sw-cream/80">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-5 w-5" aria-hidden />
                {new Date(order.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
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
            {!isComplete && order.delivery?.etaMinutes != null && (
              <div className="text-end">
                <p className="text-sm font-bold text-sw-cream/70">{t('delivery.eta')}</p>
                <p className="text-[32px] font-bold leading-none tabular-nums">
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
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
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
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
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
                  title={it.medicineName}
                  sub={`${t('delivery.qty')} ${it.quantity}`}
                  right={<span className="text-lg font-extrabold tabular-nums text-sw-forest">{formatINR(it.price * it.quantity)}</span>}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Payment ledger */}
        <section className={cardClass} aria-label={t('order.payment')}>
          <Eyebrow>{t('order.payment')}</Eyebrow>
          <h2 className="mt-2 flex items-center gap-2 text-2xl font-bold tracking-tight text-sw-forest">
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
                <span className="text-4xl font-bold leading-none tracking-tight tabular-nums text-sw-forest">
                  <Currency amount={order.totalAmount} />
                </span>
              </div>
              {order.payment.method === 'COD' && (
                <p className="mt-4 rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-forest">
                  {t('delivery.codNote')}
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
        className="sticky bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-10 ms-14 min-[600px]:ms-0 rounded-card border border-sw-hairline bg-sw-card/95 p-5 shadow-[0_12px_32px_-20px_rgb(11_61_42/0.35)] sm:p-6 min-[600px]:bottom-4"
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
                      />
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

      {['IN_TRANSIT', 'ARRIVED', 'DELIVERED'].includes(order.delivery?.status || '') && (
        <section className={cardClass} aria-label={t('pro3.del.proofPhotoLabel')}>
          <Label htmlFor="proof-photo" className="flex items-center gap-2 text-base font-bold text-sw-forest">
            <Camera className="h-5 w-5 text-sw-olive" aria-hidden />
            {t('pro3.del.proofPhotoLabel')}
          </Label>
          <Input
            id="proof-photo"
            type="file"
            accept="image/*"
            capture="environment"
            className="mt-3 min-h-14 rounded-full border-sw-hairline bg-sw-cream px-5 py-2 text-base text-sw-ink file:me-3 file:min-h-12 file:rounded-full file:border-0 file:bg-sw-forest file:px-5 file:text-base file:font-bold file:text-sw-cream"
            disabled={proofBusy}
            aria-busy={proofBusy}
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
                toast.error(friendlyError(err))
              } finally {
                setProofBusy(false)
                e.target.value = ''
              }
            }}
          />
          <p className="mt-2 text-sm leading-relaxed text-sw-muted">
            {t('pro3.del.proofPhotoHint')}
          </p>
        </section>
      )}

    {order?.id ? <DeliveryColdChain orderId={order.id} /> : null}
    </div>
  )
}
