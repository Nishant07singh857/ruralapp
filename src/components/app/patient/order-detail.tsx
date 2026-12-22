'use client'

import dynamic from 'next/dynamic'

const ColdChainBadge = dynamic(() => import('./cold-chain-badge').then(m => m.ColdChainBadge), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useCancelOrder, useOrder } from '@/lib/query/hooks'
import { useRealtimeOrder } from '@/components/app/realtime-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  ArrowLeft,
  Store,
  Truck,
  Clock,
  CreditCard,
  MapPin,
  RefreshCw,
  Package,
  CheckCircle2,
  XCircle,
  Loader2,
  ShoppingCart,
  Receipt,
  ShieldCheck,
  Pill,
  TriangleAlert,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { EmptyArt, Timeline, fmtDateTime, statusLabel } from './kit'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { GateStatusBanner } from '@/components/app/common/gate-status'
import { payOrderWithRazorpay } from '@/components/app/common/razorpay'
import { api } from '@/lib/api-client'
import { DeliveryTracking } from './delivery-tracking'
import { friendlyError } from '@/lib/friendly-error'
import { shouldShowOrderEta } from '@/lib/order-eta'

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
  mrp: number | null
  medicine?: { id: string; prescriptionRequired: boolean } | null
}

interface StatusHistoryItem {
  id: string
  status: string
  notes: string | null
  createdAt: string
}

interface Payment {
  id: string
  amount: number
  method: string
  status: string
  transactionId: string | null
}

interface Delivery {
  id: string
  status: string
  partnerId?: string | null
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  otp: string | null
  hasProofPhoto?: boolean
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
  discountAmount: number
  totalAmount: number
  deliveryAddress: string | null
  deliveryPincode: string | null
  gateStatus?: string | null
  createdAt: string
  items: OrderItem[]
  pharmacy: { id: string; name: string; address: string; city: string | null }
  payment: Payment | null
  delivery: Delivery | null
  statusHistory: StatusHistoryItem[]
}

const CANCELLABLE = ['REQUESTED', 'CONFIRMED', 'PHARMACY_RESPONDED']

export function OrderDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const orderQuery = useOrder<{ order: Order }>(id)
  const cancelOrder = useCancelOrder()
  const order = orderQuery.data?.order || null
  const loading = orderQuery.isLoading
  const error = orderQuery.error ? friendlyError(orderQuery.error) : null
  const [cancelling, setCancelling] = React.useState(false)
  const [confirmCancel, setConfirmCancel] = React.useState(false)
  const [reordering, setReordering] = React.useState(false)
  const [paying, setPaying] = React.useState(false)
  const [verifying, setVerifying] = React.useState(false)

  const { refetch } = orderQuery
  const load = React.useCallback(() => { refetch() }, [refetch])


  // Realtime subscription
  const onOrderUpdate = React.useCallback((status: string) => {
    load()
    toast.success(t('pat2.order.updated', { status: statusLabel(t, 'order.status', status)}))
  }, [load, t])
  useRealtimeOrder(id, onOrderUpdate)

  const handlePayNow = async () => {
    if (!id) return
    setPaying(true)
    try {
      const outcome = await payOrderWithRazorpay(id, {
        description: 'Medicine order',
        onVerifying: () => setVerifying(true),
      })
      if (outcome.kind === 'paid') toast.success(t('pay.verified'))
      else if (outcome.kind === 'pending-verify') toast.info(t('pay.pendingVerify'))
      else if (outcome.kind === 'not-configured') toast.error(t('pay.notConfigured'))
      else if (outcome.kind === 'dismissed') toast.info(t('pay.dismissed'))
      else toast.error(`${t('pay.failed')} (${outcome.message})`)
      load()
    } finally {
      setVerifying(false)
      setPaying(false)
    }
  }

  const handleCancel = async () => {
    setConfirmCancel(false)
    setCancelling(true)
    try {
      await cancelOrder.mutateAsync({ id, notes: 'Cancelled by patient' })
      toast.success(
        order?.payment && ['SUCCESS', 'PAID'].includes(order.payment.status)
          ? t('pat.orderCancelledRefund')
          : t('pat.orderCancelled'),
      )
      load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setCancelling(false)
    }
  }

  const handleReorder = async () => {
    if (!order) return
    setReordering(true)
    try {
      // Re-verify price/stock/Rx at the pharmacy today — never blindly
      // re-add at the old order's price.
      const unavailable: string[] = []
      let added = 0
      for (const it of order.items) {
        const medicineId = it.medicine?.id
        if (!medicineId) { unavailable.push(it.medicineName); continue }
        try {
          const data = await api.get<{
            medicine: { prescriptionRequired: boolean }
            availability: Array<{ pharmacyId: string; sellingPrice: number; mrp: number; availabilityStatus: string }>
          }>(`/medicines/${medicineId}`)
          const offer = (data.availability || []).find(
            (a) => a.pharmacyId === order.pharmacy.id && a.availabilityStatus !== 'OUT_OF_STOCK',
          )
          if (!offer) { unavailable.push(it.medicineName); continue }
          addToCart({
            pharmacyId: order.pharmacy.id,
            pharmacyName: order.pharmacy.name,
            medicineId,
            medicineName: it.medicineName,
            quantity: it.quantity,
            price: offer.sellingPrice,
            mrp: offer.mrp || undefined,
            prescriptionRequired: data.medicine.prescriptionRequired,
          })
          added++
        } catch {
          unavailable.push(it.medicineName)
        }
      }
      if (unavailable.length > 0) {
        toast.error(t('pat.reorderUnavailable', { names: unavailable.join(', ') }))
      }
      if (added > 0) {
        toast.success(t('pat.reorderPriceChanged'))
        setView('cart')
      }
    } finally {
      setReordering(false)
    }
  }

  if (!id) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <EmptyArt kind="box" title={t('pat.noOrderSelected')} action={<ArrowButton onClick={() => setView('orders')}>{t('common.back')}</ArrowButton>} />
    </div>
  )
  if (loading) return <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8"><DesignLoadingState label={t('common.loading')} rows={4} /></div>
  if (error) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <DesignErrorState title={t('common.error')} description={error} action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>} />
    </div>
  )
  if (!order) return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <EmptyArt kind="search" title={t('pat.orderNotFound')} action={<ArrowButton onClick={() => setView('orders')}>{t('common.back')}</ArrowButton>} />
    </div>
  )

  const cancellable = CANCELLABLE.includes(order.status)

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setView('orders')} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest transition-[color,background-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]">
          <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-5 w-5" aria-hidden />
          {t('common.refresh')}
        </Button>
      </div>

      {/* Header */}
      <Card variant="forest" className="p-focal border-0 shadow-none">
        <CardContent className="space-y-4 p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Eyebrow tone="lime">{t('pat2.order.eyebrow')}</Eyebrow>
              <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-cream sm:text-[2.125rem]">{order.orderCode}</h1>
            </div>
            <StatusBadge status={order.status} label={statusLabel(t, 'order.status', order.status)} />
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-base text-sw-cream/85">
            <span className="inline-flex items-center gap-2">
              <Clock className="h-5 w-5" aria-hidden /> {fmtDateTime(order.createdAt)}
            </span>
            <span className="inline-flex items-center gap-2">
              <Store className="h-5 w-5" aria-hidden /> {order.pharmacy?.name}
            </span>
            <span className="inline-flex items-center gap-2">
              {order.fulfilmentType === 'DELIVERY' ? (
                <><Truck className="h-5 w-5" aria-hidden /> {t('order.fulfilment.DELIVERY')}</>
              ) : (
                <><Store className="h-5 w-5" aria-hidden /> {t('order.fulfilment.PICKUP')}</>
              )}
            </span>
            <span className="ms-auto text-2xl font-semibold tabular-nums text-sw-lime">
              <Currency amount={order.totalAmount} />
            </span>
          </div>
        </CardContent>
      </Card>

      {['REJECTED', 'FAILED', 'CANCELLED'].includes(order.status) && (
        <div className="flex items-start gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base leading-relaxed text-sw-ink" role="alert">
          <TriangleAlert className="mt-0.5 h-6 w-6 shrink-0 text-destructive" aria-hidden />
          <span>{t('pat2.order.rejectedNote')}</span>
        </div>
      )}

      <GateStatusBanner gateStatus={order.gateStatus} />

      {order.fulfilmentType === 'DELIVERY' && order.delivery && (
        <DeliveryTracking
          orderId={order.id}
          orderStatus={order.status}
          pharmacyId={order.pharmacy.id}
          pharmacyName={order.pharmacy.name}
          delivery={order.delivery}
        />
      )}

      {order.payment && order.payment.method !== 'COD' &&
        order.payment.status !== 'SUCCESS' && order.payment.status !== 'PAID' &&
        order.status !== 'CANCELLED' && order.status !== 'REJECTED' && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 p-5 sm:p-6">
            <div className="min-w-0 flex-1 basis-48 text-base leading-relaxed">
              {verifying ? t('pay.verifying') : t('pay.online')}
            </div>
            <ArrowButton onClick={handlePayNow} disabled={paying || verifying}>
              <span className="inline-flex items-center gap-2">
                {(paying || verifying) && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
                {t('pay.payNow')}
              </span>
              <span className="tabular-nums"><Currency amount={order.payment.amount} /></span>
            </ArrowButton>
          </CardContent>
        </Card>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {/* Items + pricing */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
              <Package className="h-5 w-5 text-sw-olive" aria-hidden />
              {t('order.items')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y divide-sw-hairline">
              {order.items.map((it) => (
                <li key={it.id} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                  {/* Gradient tile stands in for the medicine photo (no image field in order data). */}
                  <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-card bg-sw-mint text-sw-forest">
                    <Pill className="h-7 w-7" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-base font-semibold text-sw-ink">{it.medicineName}</span>
                    <span className="text-sm text-sw-muted">
                      {t('cart.qty')} {it.quantity} • <Currency amount={it.price} />
                    </span>
                  </span>
                  <span className="shrink-0 text-lg font-semibold tabular-nums text-sw-forest">
                    <Currency amount={it.price * it.quantity} />
                  </span>
                </li>
              ))}
            </ul>

            <div className="space-y-2.5 border-t border-sw-hairline pt-4 text-base">
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('cart.subtotal')}</span>
                <span><Currency amount={order.medicineTotal} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('cart.delivery')}</span>
                <span><Currency amount={order.deliveryFee} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('cart.platform')}</span>
                <span><Currency amount={order.platformFee} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('cart.tax')}</span>
                <span><Currency amount={order.taxAmount} /></span>
              </div>
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-success">
                  <span>{t('cart.discount')}</span>
                  <span>-<Currency amount={order.discountAmount} /></span>
                </div>
              )}
              <div className="flex items-end justify-between gap-3 border-t border-sw-hairline pt-3">
                <span className="font-medium text-sw-forest">{t('cart.total')}</span>
                <span className="text-2xl font-semibold tabular-nums tracking-tight text-sw-forest"><Currency amount={order.totalAmount} /></span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Status timeline */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
              <Clock className="h-5 w-5 text-sw-olive" aria-hidden />{t('pat.statusTimeline')}</CardTitle>
          </CardHeader>
          <CardContent>
            {(!order.statusHistory || order.statusHistory.length === 0) ? (
              <EmptyArt kind="calendar" title={t('pat.noStatusHistory')} />
            ) : (
              <Timeline
                steps={order.statusHistory.map((h, i) => ({
                  label: statusLabel(t, 'order.status', h.status),
                  sub: fmtDateTime(h.createdAt),
                  state: i === order.statusHistory.length - 1 ? 'current' : 'done',
                }))}
              />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {/* Payment info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
              <CreditCard className="h-5 w-5 text-sw-olive" aria-hidden />
              {t('order.payment')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-base">
            {order.payment ? (
              <>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pat.method')}</span>
                  <span className="font-medium">{statusLabel(t, 'cart.method', order.payment.method)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pat.status')}</span>
                  <StatusBadge status={order.payment.status} label={statusLabel(t, 'order.payment', order.payment.status)} />
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pat.amount')}</span>
                  <span className="font-medium"><Currency amount={order.payment.amount} /></span>
                </div>
                {order.payment.transactionId && (
                  <div className="flex justify-between">
                    <span className="text-sw-muted">{t('pat.txnId')}</span>
                    <span className="break-all font-mono text-sm">{order.payment.transactionId}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-base text-sw-muted">{t('pat.noPaymentRecord')}</p>
            )}
          </CardContent>
        </Card>

        {/* Delivery info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
              {order.fulfilmentType === 'DELIVERY' ? <Truck className="h-5 w-5 text-sw-olive" aria-hidden /> : <Store className="h-5 w-5 text-sw-olive" aria-hidden />}
              {order.fulfilmentType === 'DELIVERY' ? t('order.fulfilment.DELIVERY') : t('order.fulfilment.PICKUP')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-base">
            {order.deliveryAddress && (
              <div>
                <div className="flex items-center gap-1.5 text-sm text-sw-muted">
                  <MapPin className="h-4 w-4" aria-hidden />{t('pat.address')}</div>
                <div className="mt-0.5">{order.deliveryAddress}</div>
                {order.deliveryPincode && (
                  <div className="mt-1 text-sm text-sw-muted">{t('pat2.order.pincode', { pin: order.deliveryPincode })}</div>
                )}
              </div>
            )}
            {order.fulfilmentType === 'DELIVERY' && order.delivery && (
              <>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pat.partner')}</span>
                  <span className="font-medium">{order.delivery.partnerName || t('pat2.order.autoAssigned')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pat.status')}</span>
                  <StatusBadge status={order.delivery.status} />
                </div>
                {shouldShowOrderEta(order.status, order.delivery.etaMinutes) && (
                  <div className="flex justify-between">
                    <span className="text-sw-muted">{t('delivery.eta')}</span>
                    <span className="rounded-full bg-sw-lime px-3 py-1 font-semibold text-sw-forest">
                      {t('pat2.order.etaMins', { mins: order.delivery.etaMinutes! })}
                    </span>
                  </div>
                )}
                {order.delivery.otp && order.status === 'OUT_FOR_DELIVERY' && (
                  <div className="flex items-center gap-4 p-focal p-5 text-sw-cream">
                    <ShieldCheck className="h-8 w-8 shrink-0 text-sw-lime" aria-hidden />
                    <div>
                      <div className="text-sm text-sw-cream/85">{t('pat.deliveryOtp')}</div>
                      <div className="font-mono text-3xl font-semibold tracking-[0.3em] text-sw-lime">{order.delivery.otp}</div>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <ArrowButton onClick={handleReorder} disabled={reordering}>
          <span className="inline-flex items-center gap-2">
            {reordering ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ShoppingCart className="h-5 w-5" aria-hidden />}
            {t('order.reorder')}
          </span>
        </ArrowButton>
        {cancellable && (
          <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
            <Button variant="outline" className="border-destructive/50 text-destructive hover:bg-destructive/5" onClick={() => setConfirmCancel(true)} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <XCircle className="h-5 w-5" aria-hidden />}
              {t('order.cancel')}
            </Button>
            <AlertDialogContent className="max-h-[90dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-xl font-medium tracking-tight text-sw-forest">{t('pat.cancelThisOrder')}</AlertDialogTitle>
                <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
                  {t('pat2.order.cancelDesc')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={cancelling}>{t('common.cancel')}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {cancelling ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CheckCircle2 className="h-5 w-5" aria-hidden />}
                  {t('pat2.order.confirmCancel')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      <p className="flex items-center gap-2 pt-1 text-sm text-sw-muted">
        <Receipt className="h-4 w-4 shrink-0" aria-hidden /> {t('pat2.order.liveNote')}
      </p>
      {order?.id ? <ColdChainBadge orderId={order.id} /> : null}
    </div>
  )
}
