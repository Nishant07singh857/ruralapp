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
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  ArrowLeft, Store, Truck, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, XCircle, Loader2, ShoppingCart, Receipt, ShieldCheck,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { GateStatusBanner } from '@/components/app/common/gate-status'
import { payOrderWithRazorpay } from '@/components/app/common/razorpay'
import { DeliveryTracking } from './delivery-tracking'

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

const STATUS_DOT: Record<string, string> = {
  REQUESTED: 'bg-amber-500',
  PHARMACY_RESPONDED: 'bg-amber-500',
  PRESCRIPTION_VERIFICATION: 'bg-purple-500',
  CONFIRMED: 'bg-sky-500',
  PREPARING: 'bg-sky-500',
  READY_FOR_PICKUP: 'bg-teal-500',
  OUT_FOR_DELIVERY: 'bg-teal-500',
  DELIVERED: 'bg-emerald-500',
  CANCELLED: 'bg-zinc-400',
  REJECTED: 'bg-rose-500',
  FAILED: 'bg-rose-500',
}

export function OrderDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const orderQuery = useOrder<{ order: Order }>(id)
  const cancelOrder = useCancelOrder()
  const order = orderQuery.data?.order || null
  const loading = orderQuery.isLoading
  const error = orderQuery.error ? (orderQuery.error as Error).message : null
  const [cancelling, setCancelling] = React.useState(false)
  const [confirmCancel, setConfirmCancel] = React.useState(false)
  const [reordering, setReordering] = React.useState(false)
  const [paying, setPaying] = React.useState(false)
  const [verifying, setVerifying] = React.useState(false)

  const { refetch } = orderQuery
  const load = React.useCallback(() => { refetch() }, [refetch])

  React.useEffect(() => { if (error) toast.error(error) }, [error])

  // Realtime subscription
  const onOrderUpdate = React.useCallback((status: string) => {
    load()
    toast.success(`Order updated: ${t(`order.status.${status}`) || status}`)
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
      toast.success(t('pat.orderCancelledRefund'))
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setCancelling(false)
    }
  }

  const handleReorder = async () => {
    if (!order) return
    setReordering(true)
    try {
      for (const it of order.items) {
        addToCart({
          pharmacyId: order.pharmacy.id,
          pharmacyName: order.pharmacy.name,
          medicineId: it.medicine?.id,
          medicineName: it.medicineName,
          quantity: it.quantity,
          price: it.price,
          mrp: it.mrp || undefined,
          prescriptionRequired: it.medicine?.prescriptionRequired,
        })
      }
      toast.success(t('pat.itemsAddedCart'))
      setView('cart')
    } finally {
      setReordering(false)
    }
  }

  if (!id) return <EmptyState icon={Package} title={t('pat.noOrderSelected')} actionLabel={t('common.back')} onAction={() => setView('orders')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!order) return <EmptyState icon={Package} title={t('pat.orderNotFound')} actionLabel={t('common.back')} onAction={() => setView('orders')} />

  const cancellable = CANCELLABLE.includes(order.status)

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('orders')}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
        >
          <ArrowLeft className="h-4 w-4" /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Header */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs text-muted-foreground">{t('order.code')}</div>
              <h1 className="text-xl md:text-2xl font-semibold">{order.orderCode}</h1>
            </div>
            <StatusBadge status={order.status} label={t(`order.status.${order.status}`) || order.status} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {new Date(order.createdAt).toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-1">
              <Store className="h-3 w-3" /> {order.pharmacy?.name}
            </span>
            <span className="inline-flex items-center gap-1">
              {order.fulfilmentType === 'DELIVERY' ? (
                <><Truck className="h-3 w-3" /> {t('order.fulfilment.DELIVERY')}</>
              ) : (
                <><Store className="h-3 w-3" /> {t('order.fulfilment.PICKUP')}</>
              )}
            </span>
          </div>
        </CardContent>
      </Card>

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
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px] text-sm">
              {verifying ? t('pay.verifying') : t('pay.online')}
            </div>
            <Button className="min-h-12 px-6" onClick={handlePayNow} disabled={paying || verifying}>
              {(paying || verifying) && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('pay.payNow')} • <Currency amount={order.payment.amount} />
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Items + pricing */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              {t('order.items')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('cart.medicine')}</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">{t('med.price')}</TableHead>
                    <TableHead className="text-right">{t('order.total')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="font-medium text-sm">{it.medicineName}</TableCell>
                      <TableCell className="text-right tabular-nums">{it.quantity}</TableCell>
                      <TableCell className="text-right"><Currency amount={it.price} /></TableCell>
                      <TableCell className="text-right font-medium">
                        <Currency amount={it.price * it.quantity} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('cart.subtotal')}</span>
                <span><Currency amount={order.medicineTotal} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('cart.delivery')}</span>
                <span><Currency amount={order.deliveryFee} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('cart.platform')}</span>
                <span><Currency amount={order.platformFee} /></span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('cart.tax')}</span>
                <span><Currency amount={order.taxAmount} /></span>
              </div>
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>{t('cart.discount')}</span>
                  <span>-<Currency amount={order.discountAmount} /></span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-border font-semibold text-base">
                <span>{t('cart.total')}</span>
                <span><Currency amount={order.totalAmount} /></span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Status timeline */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Loader2 className="h-4 w-4 text-primary" />{t('pat.statusTimeline')}</CardTitle>
          </CardHeader>
          <CardContent>
            {(!order.statusHistory || order.statusHistory.length === 0) ? (
              <EmptyState icon={Clock} title={t('pat.noStatusHistory')} />
            ) : (
              <ol className="relative space-y-3 ml-2">
                {order.statusHistory.map((h, i) => {
                  const isLast = i === order.statusHistory.length - 1
                  const dotColor = STATUS_DOT[h.status] || 'bg-muted-foreground'
                  return (
                    <li key={h.id} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span className={`h-3 w-3 rounded-full ${dotColor} ring-2 ring-background`} />
                        {!isLast && <span className="w-px bg-border flex-1 min-h-[1.5rem]" />}
                      </div>
                      <div className="flex-1 pb-1 -mt-0.5">
                        <div className="text-sm font-medium">{t(`order.status.${h.status}`) || h.status}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {new Date(h.createdAt).toLocaleString()}
                        </div>
                        {h.notes && (
                          <div className="text-xs text-muted-foreground mt-0.5">{h.notes}</div>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Payment info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              {t('order.payment')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {order.payment ? (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('pat.method')}</span>
                  <span className="font-medium">{t(`cart.method.${order.payment.method}`) || order.payment.method}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('pat.status')}</span>
                  <StatusBadge status={order.payment.status} label={t(`order.payment.${order.payment.status}`) || order.payment.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('pat.amount')}</span>
                  <span className="font-medium"><Currency amount={order.payment.amount} /></span>
                </div>
                {order.payment.transactionId && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t('pat.txnId')}</span>
                    <span className="font-mono text-xs">{order.payment.transactionId}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">{t('pat.noPaymentRecord')}</p>
            )}
          </CardContent>
        </Card>

        {/* Delivery info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              {order.fulfilmentType === 'DELIVERY' ? <Truck className="h-4 w-4 text-primary" /> : <Store className="h-4 w-4 text-primary" />}
              {order.fulfilmentType === 'DELIVERY' ? t('order.fulfilment.DELIVERY') : t('order.fulfilment.PICKUP')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {order.deliveryAddress && (
              <div>
                <div className="text-muted-foreground text-xs flex items-center gap-1">
                  <MapPin className="h-3 w-3" />{t('pat.address')}</div>
                <div className="mt-0.5">{order.deliveryAddress}</div>
                {order.deliveryPincode && (
                  <div className="text-xs text-muted-foreground mt-0.5">Pincode: {order.deliveryPincode}</div>
                )}
              </div>
            )}
            {order.fulfilmentType === 'DELIVERY' && order.delivery && (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('pat.partner')}</span>
                  <span className="font-medium">{order.delivery.partnerName || 'Auto-assigned'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('pat.status')}</span>
                  <StatusBadge status={order.delivery.status} />
                </div>
                {order.delivery.etaMinutes != null && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ETA</span>
                    <span className="font-medium">{order.delivery.etaMinutes} min</span>
                  </div>
                )}
                {order.delivery.otp && (
                  <div className="rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-2 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4" />
                    <div>
                      <div className="text-[11px] text-emerald-700">{t('pat.deliveryOtp')}</div>
                      <div className="font-mono text-lg font-semibold tracking-wider">{order.delivery.otp}</div>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2 pt-2">
        <Button
          variant="outline"
          onClick={handleReorder}
          disabled={reordering}
        >
          {reordering ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />}
          {t('order.reorder')}
        </Button>
        {cancellable && (
          <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
            <Button variant="destructive" onClick={() => setConfirmCancel(true)} disabled={cancelling}>
              {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
              {t('order.cancel')}
            </Button>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t('pat.cancelThisOrder')}</AlertDialogTitle>
                <AlertDialogDescription>
                  This action cannot be undone. Any payment will be refunded.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={cancelling}>{t('common.cancel')}</AlertDialogCancel>
                <AlertDialogAction
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Confirm cancel
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        <Button variant="ghost" onClick={() => setView('orders')}>
          {t('common.back')}
        </Button>
      </div>

      <div className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
        <Receipt className="h-3 w-3" /> Order data updates live when the pharmacy changes its status.
      </div>
      {order?.id ? <ColdChainBadge orderId={order.id} /> : null}
    </div>
  )
}
