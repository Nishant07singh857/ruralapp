'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useRealtimeOrder } from '@/components/app/realtime-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  ArrowLeft, Truck, Store, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, XCircle, Loader2, Receipt, User, FileText, Bike,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { GateStatusBanner } from '@/components/app/common/gate-status'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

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
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  // No otp field: the delivery OTP is the patient's secret, never sent to pharmacy.
}

interface Prescription {
  id: string
  status: string
  doctorName: string | null
  documentUrl: string | null
  notes: string | null
  issuedAt: string | null
  items: { id: string; medicineName: string; strength: string | null; quantity: number | null }[]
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
  prescriptionId: string | null
  gateStatus?: string | null
  createdAt: string
  items: OrderItem[]
  pharmacy: { id: string; name: string; address: string }
  patient?: { user?: { name: string; phone?: string | null }; address?: string | null; pincode?: string | null } | null
  payment: Payment | null
  delivery: Delivery | null
  statusHistory: StatusHistoryItem[]
}

const STATUS_DOT: Record<string, string> = {
  REQUESTED: 'bg-warning',
  PHARMACY_RESPONDED: 'bg-warning',
  PRESCRIPTION_VERIFICATION: 'bg-warning',
  CONFIRMED: 'bg-sw-olive',
  PREPARING: 'bg-sw-olive',
  READY_FOR_PICKUP: 'bg-sw-olive',
  OUT_FOR_DELIVERY: 'bg-sw-olive',
  DELIVERED: 'bg-sw-forest',
  CANCELLED: 'bg-sw-muted',
  REJECTED: 'bg-destructive',
  FAILED: 'bg-destructive',
}

export function PhOrderDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [order, setOrder] = React.useState<Order | null>(null)
  const [prescription, setPrescription] = React.useState<Prescription | null>(null)
  const [rxError, setRxError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [acting, setActing] = React.useState(false)
  const [verifying, setVerifying] = React.useState(false)
  const [rejectConfirm, setRejectConfirm] = React.useState(false)
  const [gateActing, setGateActing] = React.useState(false)
  const [gateReason, setGateReason] = React.useState('')

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ order: Order }>(`/orders/${id}`)
      setOrder(data.order)
      if (data.order?.prescriptionId) {
        try {
          const rx = await api.get<{ prescription: Prescription }>(`/prescriptions/${data.order.prescriptionId}`)
          setPrescription(rx.prescription)
          setRxError(null)
        } catch (e: any) {
          // Never swallow: an unverifiable prescription blocks Accept.
          setPrescription(null)
          setRxError(e?.message || t('pro3.pharm.rxLoadError'))
        }
      } else {
        setPrescription(null)
        setRxError(null)
      }
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [id, t])

  React.useEffect(() => { load() }, [load])

  const onOrderUpdate = React.useCallback((status: string) => {
    load()
    toast.success(t('pharmv2.toastOrderUpdated', { status: t(`order.status.${status}`) || status }))
  }, [load, t])
  useRealtimeOrder(id, onOrderUpdate)

  // Also refresh on global event
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const changeStatus = async (nextStatus: string) => {
    if (nextStatus === 'CONFIRMED' && order?.prescriptionId && (!prescription || rxError)) {
      toast.error(t('pro3.pharm.rxBlocksAccept'))
      return
    }
    setActing(true)
    try {
      await api.post(`/orders/${id}/status`, { status: nextStatus })
      toast.success(t('pharmv2.toastOrderMarked', { status: t(`order.status.${nextStatus}`) || nextStatus }))
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setActing(false)
    }
  }

  const verifyRx = async (verdict: 'VERIFIED' | 'REJECTED') => {
    if (!order?.prescriptionId) return
    setVerifying(true)
    try {
      await api.patch(`/prescriptions/${order.prescriptionId}`, { status: verdict })
      toast.success(t(verdict === 'VERIFIED' ? 'pharmv2.toastRxVerified' : 'pharmv2.toastRxRejected'))
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setVerifying(false)
    }
  }

  // Schedule H/H1 gate decision. API: PATCH /orders/[id]/gate
  // { action: 'APPROVE' | 'REJECT', reason? } — reason required to reject.
  // Errors surface verbatim; state reloads from the server — never optimistic.
  const decideGate = async (action: 'APPROVE' | 'REJECT') => {
    if (action === 'REJECT' && !gateReason.trim()) {
      toast.error(t('lic.reason'))
      return
    }
    setGateActing(true)
    try {
      await api.patch(`/orders/${id}/gate`, {
        action,
        ...(action === 'REJECT' ? { reason: gateReason.trim() } : {}),
      })
      toast.success(t('gate.actionDone'))
      load()
    } catch (e: any) {
      toast.error(e?.message || t('pro3.pharm.gateFailed'))
    } finally {
      setGateActing(false)
    }
  }

  if (!id) return <EmptyState icon={Package} title={t('pro3.pharm.noOrderSelected')} actionLabel={t('common.back')} onAction={() => setView('ph-orders')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!order) return <EmptyState icon={Package} title={t('pro3.pharm.orderNotFound')} actionLabel={t('common.back')} onAction={() => setView('ph-orders')} />

  const isMine = !pharmacyId || order.pharmacy?.id === pharmacyId
  const rxPending = order.prescriptionId && (!prescription || prescription.status === 'UPLOADED')
  // Accept is blocked while the prescription could not be loaded/verified.
  const rxBlocksAccept = !!order.prescriptionId && (!prescription || !!rxError)

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('ph-orders')}
          className="inline-flex min-h-12 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          {t('common.refresh')}
        </Button>
      </div>

      {/* Header */}
      <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
        <CardContent className="space-y-3 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <Eyebrow className="text-[13px] font-extrabold">{t('order.code')}</Eyebrow>
              <h1 className="mt-1 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">{order.orderCode}</h1>
            </div>
            <StatusBadge status={order.status} label={t(`order.status.${order.status}`) || order.status} />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-4 w-4 shrink-0" aria-hidden /> {new Date(order.createdAt).toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-1">
              <Store className="h-4 w-4 shrink-0" aria-hidden /> {order.pharmacy?.name}
            </span>
            <span className="inline-flex items-center gap-1">
              {order.fulfilmentType === 'DELIVERY' ? (
                <><Truck className="h-4 w-4 shrink-0" aria-hidden /> {t('order.fulfilment.DELIVERY')}</>
              ) : (
                <><Store className="h-4 w-4 shrink-0" aria-hidden /> {t('order.fulfilment.PICKUP')}</>
              )}
            </span>
            <span className="inline-flex items-center gap-1">
              <User className="h-4 w-4 shrink-0" aria-hidden /> {order.patient?.user?.name || t('pro3.pharm.patient')}
            </span>
          </div>
        </CardContent>
      </Card>

      <GateStatusBanner gateStatus={order.gateStatus} />
      {order.gateStatus === 'PENDING' && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px] text-base">{t('gate.pendingNote')}</div>
            <input
              value={gateReason}
              onChange={(e) => setGateReason(e.target.value)}
              placeholder={t('lic.reason')}
              aria-label={t('lic.reason')}
              className="min-h-14 min-w-[180px] flex-1 rounded-full border border-input bg-sw-card px-5 text-base focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            />
            <Button arrowChip disabled={gateActing} onClick={() => decideGate('APPROVE')}>
              {gateActing && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('gate.approve')}
            </Button>
            <Button variant="destructive" disabled={gateActing} onClick={() => decideGate('REJECT')}>
              {t('gate.reject')}
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Items + pricing */}
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <Package className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('order.items')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <ul className="divide-y divide-sw-hairline">
              {order.items.map((it) => (
                <li key={it.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0">
                    <span className="text-lg font-bold text-sw-forest">{it.medicineName}</span>
                    {it.medicine?.prescriptionRequired && (
                      <Badge variant="outline" className="ms-2 rounded-full border-destructive/40 bg-destructive/10 px-3 py-1 text-[13px] font-extrabold text-destructive">Rx</Badge>
                    )}
                    <div className="text-sm text-sw-muted">
                      {t('pro3.pharm.qtyLabel', { n: it.quantity })} · <Currency amount={it.price} />
                    </div>
                  </div>
                  <span className="text-xl font-bold tabular-nums text-sw-forest">
                    <Currency amount={it.price * it.quantity} />
                  </span>
                </li>
              ))}
            </ul>

            <div className="space-y-1.5 text-base tabular-nums">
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
                <div className="flex justify-between text-sw-olive">
                  <span>{t('cart.discount')}</span>
                  <span>-<Currency amount={order.discountAmount} /></span>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-4 border-t border-sw-hairline pt-3 text-[24px] font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">
                <span>{t('cart.total')}</span>
                <span><Currency amount={order.totalAmount} /></span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Status timeline */}
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <Clock className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.pharm.statusTimeline')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(!order.statusHistory || order.statusHistory.length === 0) ? (
              <EmptyState icon={Clock} title={t('pro3.pharm.noStatusHistory')} />
            ) : (
              <ol className="relative ms-2 space-y-4">
                {order.statusHistory.map((h, i) => {
                  const isLast = i === order.statusHistory.length - 1
                  const dotColor = STATUS_DOT[h.status] || 'bg-sw-muted'
                  return (
                    <li key={h.id} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span className={`mt-1 size-3.5 shrink-0 rounded-full ${dotColor} ring-4 ring-sw-mint`} aria-hidden />
                        {!isLast && <span className="w-px bg-border flex-1 min-h-[1.5rem]" />}
                      </div>
                      <div className="flex-1 pb-1 -mt-0.5">
                        <div className="text-base font-bold">{t(`order.status.${h.status}`) || h.status}</div>
                        <div className="text-sm text-sw-muted">
                          {new Date(h.createdAt).toLocaleString()}
                        </div>
                        {h.notes && (
                          <div className="text-sm text-sw-muted mt-0.5">{h.notes}</div>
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

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Patient info */}
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <User className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.pharm.patient')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-base [&>*+*]:border-t [&>*+*]:border-sw-hairline [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
            <div className="flex justify-between">
              <span className="text-sw-muted">{t('pro3.pharm.name')}</span>
              <span className="font-bold">{order.patient?.user?.name || '—'}</span>
            </div>
            {order.patient?.user?.phone && (
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('pro3.pharm.phone')}</span>
                <span className="font-bold">{order.patient.user.phone}</span>
              </div>
            )}
            {(order.deliveryAddress || order.patient?.address) && (
              <div>
                <div className="text-sw-muted text-sm flex items-center gap-1">
                  <MapPin className="h-4 w-4" aria-hidden /> {t('pro3.pharm.address')}
                </div>
                <div className="mt-0.5">{order.deliveryAddress || order.patient?.address}</div>
                {(order.deliveryPincode || order.patient?.pincode) && (
                  <div className="text-sm text-sw-muted mt-0.5">
                    {t('pro3.pharm.pincodeLabel', { pin: order.deliveryPincode || order.patient?.pincode || '' })}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Payment info */}
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <CreditCard className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('order.payment')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-base [&>*+*]:border-t [&>*+*]:border-sw-hairline [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
            {order.payment ? (
              <>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pro3.pharm.method')}</span>
                  <span className="font-bold">{t(`cart.method.${order.payment.method}`) || order.payment.method}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pro3.pharm.status')}</span>
                  <StatusBadge status={order.payment.status} label={t(`order.payment.${order.payment.status}`) || order.payment.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-sw-muted">{t('pro3.pharm.amount')}</span>
                  <span className="font-bold"><Currency amount={order.payment.amount} /></span>
                </div>
                {order.payment.transactionId && (
                  <div className="flex justify-between">
                    <span className="text-sw-muted">{t('pro3.pharm.txnId')}</span>
                    <span className="break-all text-end font-mono text-sm">{order.payment.transactionId}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-base text-sw-muted">{t('pro3.pharm.noPaymentRecord')}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Delivery info */}
      {order.fulfilmentType === 'DELIVERY' && order.delivery && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <Truck className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.pharm.delivery')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-base [&>*+*]:border-t [&>*+*]:border-sw-hairline [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
            <div className="flex justify-between">
              <span className="text-sw-muted">{t('pro3.pharm.partner')}</span>
              <span className="font-bold">{order.delivery.partnerName || t('pro3.pharm.autoAssigned')}</span>
            </div>
            {order.delivery.partnerPhone && (
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('pro3.pharm.phone')}</span>
                <span className="font-bold">{order.delivery.partnerPhone}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-sw-muted">{t('pro3.pharm.status')}</span>
              <StatusBadge status={order.delivery.status} />
            </div>
            {order.delivery.etaMinutes != null && (
              <div className="flex justify-between">
                <span className="text-sw-muted">{t('pro3.pharm.eta')}</span>
                <span className="font-bold">{t('pro3.pharm.minutes', { n: order.delivery.etaMinutes })}</span>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Prescription load failure — visible, and Accept stays blocked */}
      {order.prescriptionId && rxError && (
        <Card className="rounded-[22px] border-destructive/50 bg-destructive/10 shadow-none" role="alert">
          <CardContent className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-lg font-bold text-destructive">{t('pro3.pharm.rxLoadErrorTitle')}</p>
              <p className="mt-1 text-base leading-relaxed text-sw-ink">{rxError}</p>
              <p className="mt-1 text-base font-semibold text-sw-ink">{t('pro3.pharm.rxBlocksAccept')}</p>
            </div>
            <Button variant="outline" className="min-h-12 px-5" onClick={load}>
              <RefreshCw className="h-4 w-4" aria-hidden /> {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Prescription verification card */}
      {order.prescriptionId && prescription && (
        <Card className={`rounded-[22px] border-sw-hairline bg-sw-card shadow-none ${rxPending ? 'border-sw-lime' : ''}`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
              <FileText className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.pharm.rxVerification')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-base font-bold">{prescription.doctorName || t('pro3.pharm.unknownDoctor')}</div>
                {prescription.issuedAt && (
                  <div className="text-sm text-sw-muted">
                    {t('pro3.pharm.issuedOn', { date: new Date(prescription.issuedAt).toLocaleDateString() })}
                  </div>
                )}
              </div>
              <StatusBadge status={prescription.status} label={t(`rx.status.${prescription.status}`) || prescription.status} />
            </div>

            {prescription.documentUrl && (
              <a
                href={prescription.documentUrl}
                target="_blank"
                rel="noreferrer"
                className="pressable flex min-h-14 items-center rounded-full border border-dashed border-sw-olive/60 px-5 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-mint focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                {t('pro3.pharm.viewRxDocument')} ↗
              </a>
            )}

            {prescription.items?.length > 0 && (
              <ul className="divide-y divide-sw-hairline rounded-[20px] border border-sw-hairline bg-sw-card px-4">
                {prescription.items.map((it) => (
                  <li key={it.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <span className="text-lg font-bold text-sw-forest">
                      {it.medicineName}
                      {it.strength && <span className="ms-2 text-base font-bold text-sw-muted">{it.strength}</span>}
                    </span>
                    <span className="tabular-nums text-sw-ink">{t('pro3.pharm.qtyLabel', { n: it.quantity ?? '—' })}</span>
                  </li>
                ))}
              </ul>
            )}

            {prescription.notes && (
              <div className="rounded-[20px] bg-sw-sage px-4 py-3 text-base">
                <span className="text-sm text-sw-muted">{t('rx.notes')}: </span>
                {prescription.notes}
              </div>
            )}

            {rxPending && isMine && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  variant="destructive"
                  onClick={() => verifyRx('REJECTED')}
                  disabled={verifying}
                >
                  {verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                  {t('pro3.pharm.rejectRx')}
                </Button>
                <ArrowButton onClick={() => verifyRx('VERIFIED')} disabled={verifying}>
                  {verifying ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CheckCircle2 className="h-5 w-5" aria-hidden />}
                  {t('pro3.pharm.verifyRx')}
                </ArrowButton>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Status action buttons */}
      {isMine && (
        <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-[22px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] min-[600px]:bottom-6">

          {order.status === 'REQUESTED' && (
            <>
              <Button
                variant="destructive"
                onClick={() => setRejectConfirm(true)}
                disabled={acting}
              >
                {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                {t('phdash.rejectOrder')}
              </Button>
              <ArrowButton onClick={() => changeStatus('CONFIRMED')} disabled={acting || rxBlocksAccept}>
                {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {t('phdash.acceptOrder')}
              </ArrowButton>
            </>
          )}
          {order.status === 'CONFIRMED' && (
            <ArrowButton onClick={() => changeStatus('PREPARING')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />}
              {t('phdash.markPreparing')}
            </ArrowButton>
          )}
          {order.status === 'PREPARING' && (
            <>
              {order.fulfilmentType === 'PICKUP' ? (
                <ArrowButton onClick={() => changeStatus('READY_FOR_PICKUP')} disabled={acting}>
                  {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Store className="h-4 w-4" />}
                  {t('phdash.markReady')}
                </ArrowButton>
              ) : (
                <>
                  <Button variant="outline" onClick={() => changeStatus('READY_FOR_PICKUP')} disabled={acting}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Store className="h-4 w-4" aria-hidden />}
                    {t('phdash.markReady')}
                  </Button>
                  <ArrowButton onClick={() => changeStatus('OUT_FOR_DELIVERY')} disabled={acting}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bike className="h-4 w-4" />}
                    {t('phdash.markDispatched')}
                  </ArrowButton>
                </>
              )}
            </>
          )}
          {order.status === 'READY_FOR_PICKUP' && order.fulfilmentType === 'PICKUP' && (
            <ArrowButton onClick={() => changeStatus('DELIVERED')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t('phdash.markDelivered')}
            </ArrowButton>
          )}
          {order.status === 'READY_FOR_PICKUP' && order.fulfilmentType !== 'PICKUP' && (
            <ArrowButton onClick={() => changeStatus('OUT_FOR_DELIVERY')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
              {t('phdash.markDispatched')}
            </ArrowButton>
          )}
          {order.status === 'OUT_FOR_DELIVERY' && (
            <span className="inline-flex min-h-12 items-center text-base text-sw-muted">
              {t('delivery.otpRequired')}
            </span>
          )}
        </div>
      )}

      <div className="text-sm text-sw-muted flex items-center gap-1 pt-1">
        <Receipt className="h-4 w-4" aria-hidden /> {t('pro3.pharm.orderLiveNote')}
      </div>

      {/* Reject confirm */}
      <AlertDialog open={rejectConfirm} onOpenChange={setRejectConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('pro3.pharm.rejectOrderTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('pro3.pharm.rejectOrderBody', { code: order.orderCode })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { setRejectConfirm(false); changeStatus('REJECTED') }}
            >
              <XCircle className="h-4 w-4" />
              {t('pro3.pharm.rejectOrder')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
