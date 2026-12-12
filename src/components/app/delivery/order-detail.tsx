'use client'

import dynamic from 'next/dynamic'

const DeliveryColdChain = dynamic(() => import('./cold-chain').then(m => m.DeliveryColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  ArrowLeft, Store, Truck, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, Phone, ShieldCheck, Navigation, Loader2, AlertTriangle,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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

const DELIVERY_STATUS_BADGE: Record<string, string> = {
  ASSIGNED: 'bg-amber-100 text-amber-800 border-amber-200',
  ACCEPTED: 'bg-amber-100 text-amber-800 border-amber-200',
  AT_PHARMACY: 'bg-teal-100 text-teal-800 border-teal-200',
  PICKED_UP: 'bg-teal-100 text-teal-800 border-teal-200',
  IN_TRANSIT: 'bg-teal-100 text-teal-800 border-teal-200',
  ARRIVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  DELIVERED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
}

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

  if (!id) return <EmptyState icon={Package} title="No order selected" actionLabel={t('common.back')} onAction={() => setView('del-dashboard')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!order || !order.delivery) return <EmptyState icon={Package} title={t('delivery.notFound')} actionLabel={t('common.back')} onAction={() => setView('del-dashboard')} />

  const deliveryStatus = order.delivery.status
  const next = DELIVERY_NEXT[deliveryStatus]
  const isReadyForDelivery = next === 'DELIVERED'
  const isComplete = deliveryStatus === 'DELIVERED'

  // Stepper — only show steps at/after ACCEPTED.
  const currentStepIdx = DELIVERY_STEPS.indexOf(deliveryStatus)

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('del-dashboard')}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
        >
          <ArrowLeft className="h-4 w-4" /> {t('common.back')}
        </button>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.retry')}>
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{t('common.retry')}</span>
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
            <span className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium ${DELIVERY_STATUS_BADGE[deliveryStatus] || 'bg-muted text-muted-foreground border-border'}`}>
              {t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {new Date(order.createdAt).toLocaleString()}
            </span>
            <span className="inline-flex items-center gap-1">
              <Store className="h-3 w-3" /> {order.pharmacy?.name}
            </span>
            <span className="inline-flex items-center gap-1">
              <Truck className="h-3 w-3" /> {t('order.fulfilment.DELIVERY')}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Stepper */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-1 overflow-x-auto pb-2" role="list" aria-label="Delivery status">
            {DELIVERY_STEPS.map((step, i) => {
              const isDone = i < currentStepIdx
              const isCurrent = i === currentStepIdx
              const isFuture = i > currentStepIdx
              const dotColor = isDone ? 'bg-emerald-500' : isCurrent ? 'bg-primary' : 'bg-muted-foreground/40'
              return (
                <React.Fragment key={step}>
                  <div className="flex flex-col items-center gap-1 min-w-[64px]" role="listitem">
                    <span className={`h-3 w-3 rounded-full ${dotColor} ${isCurrent ? 'ring-2 ring-primary/30' : ''}`} />
                    <span className={`text-[10px] text-center leading-tight ${isFuture ? 'text-muted-foreground/60' : 'text-foreground'}`}>
                      {t(`delivery.status.${step}`) || step}
                    </span>
                  </div>
                  {i < DELIVERY_STEPS.length - 1 && (
                    <div className={`h-px flex-1 min-w-[12px] ${i < currentStepIdx ? 'bg-emerald-400' : 'bg-border'}`} />
                  )}
                </React.Fragment>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Pickup (pharmacy) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Store className="h-4 w-4 text-primary" />
              {t('delivery.pickupFrom')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="font-medium">{order.pharmacy?.name}</div>
            <div className="text-xs text-muted-foreground flex items-start gap-1">
              <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
              <span>
                {order.pharmacy?.address}
                {order.pharmacy?.city ? `, ${order.pharmacy.city}` : ''}
                {order.pharmacy?.pincode ? ` — ${order.pharmacy.pincode}` : ''}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Drop (patient) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Navigation className="h-4 w-4 text-primary" />
              {t('delivery.deliverTo')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="font-medium">{order.patient?.user?.name || 'Patient'}</div>
            <div className="text-xs text-muted-foreground flex items-start gap-1">
              <MapPin className="h-3 w-3 mt-0.5 shrink-0" />
              <span>
                {order.deliveryAddress || order.patient?.address || '—'}
                {order.deliveryPincode ? ` — ${order.deliveryPincode}` : ''}
              </span>
            </div>
            {order.patient?.user?.phone && (
              <a
                href={`tel:${order.patient.user.phone}`}
                className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline pt-1"
                aria-label={t('delivery.callPatient')}
              >
                <Phone className="h-3.5 w-3.5" /> {order.patient.user.phone}
                <span className="text-xs text-muted-foreground">· {t('delivery.callPatient')}</span>
              </a>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Map placeholder (pharmacy pincode → patient pincode) */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" />
            {t('delivery.mapTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div
            className="relative rounded-lg border border-border/60 bg-gradient-to-br from-emerald-50 via-background to-teal-50 h-44 flex items-center justify-center overflow-hidden"
            role="img"
            aria-label={t('delivery.mapAriaLabel')}
          >
            <div className="absolute inset-0 opacity-30">
              {/* decorative grid */}
              <div className="grid grid-cols-6 grid-rows-4 h-full w-full">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div key={i} className="border border-border/40" />
                ))}
              </div>
            </div>
            <div className="relative flex items-center justify-between w-full px-6 sm:px-10">
              <div className="text-center">
                <div className="h-8 w-8 rounded-full bg-teal-600 text-white flex items-center justify-center mx-auto shadow-sm">
                  <Store className="h-4 w-4" />
                </div>
                <div className="text-[10px] text-muted-foreground mt-1">{t('delivery.pharmacyPin')}</div>
                <div className="text-xs font-medium">{order.pharmacy?.pincode || '—'}</div>
              </div>
              <div className="flex-1 mx-3 h-px border-t border-dashed border-primary/40 relative">
                <Truck className="absolute -top-2 left-1/2 -translate-x-1/2 h-4 w-4 text-primary" />
              </div>
              <div className="text-center">
                <div className="h-8 w-8 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto shadow-sm">
                  <Navigation className="h-4 w-4" />
                </div>
                <div className="text-[10px] text-muted-foreground mt-1">{t('delivery.patientPin')}</div>
                <div className="text-xs font-medium">{order.deliveryPincode || '—'}</div>
              </div>
            </div>
          </div>
          <div className="text-[11px] text-muted-foreground mt-2 flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-amber-600" />
            {t('delivery.mapDisclaimer')}
          </div>
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Items */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" />
              {t('order.items')}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('delivery.medicine')}</TableHead>
                    <TableHead className="text-right">{t('delivery.qty')}</TableHead>
                    <TableHead className="text-right">{t('delivery.price')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="font-medium text-sm">{it.medicineName}</TableCell>
                      <TableCell className="text-right tabular-nums">{it.quantity}</TableCell>
                      <TableCell className="text-right"><Currency amount={it.price * it.quantity} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Payment + OTP */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-primary" />
              {t('order.payment')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {order.payment && (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('delivery.method')}</span>
                  <span className="font-medium">
                    {order.payment.method === 'COD' ? t('delivery.cod') : t('delivery.upi')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('delivery.paymentStatus')}</span>
                  <StatusBadge status={order.payment.status} label={t(`order.payment.${order.payment.status}`) || order.payment.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('delivery.amountToCollect')}</span>
                  <span className="font-semibold"><Currency amount={order.totalAmount} /></span>
                </div>
                {order.payment.method === 'COD' && (
                  <div className="rounded-md bg-amber-50 text-amber-800 border border-amber-200 px-3 py-2 text-xs">
                    {t('delivery.codNote')}
                  </div>
                )}
              </>
            )}

            {!isComplete && (
              <div className="rounded-md bg-muted/40 border px-3 py-2 text-xs text-muted-foreground">
                The customer will share their delivery OTP with you at the door. Never mark delivered without it.
              </div>
            )}

            {order.delivery?.etaMinutes != null && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t('delivery.eta')}</span>
                <span className="font-medium">{order.delivery.etaMinutes} {t('delivery.min')}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Actions */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-primary" />
            {t('delivery.statusActions')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {isComplete ? (
            <div className="rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-3 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              <span>{t('delivery.completeMsg')}</span>
            </div>
          ) : (
            <>
              {isReadyForDelivery && (
                <div className="space-y-2">
                  <Label htmlFor="otp" className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                    {t('delivery.otpVerifyLabel')}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="otp"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      placeholder={t('delivery.otpPlaceholder')}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                      className="font-mono tracking-widest"
                      autoComplete="one-time-code"
                    />
                    <Button
                      onClick={() => advance('DELIVERED')}
                      disabled={busy}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                      {t('delivery.verifyAndDeliver')}
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{t('delivery.otpInstructions')}</p>
                </div>
              )}

              {!isReadyForDelivery && next && (
                <Button
                  onClick={() => advance(next)}
                  disabled={busy}
                  size="lg"
                  className="w-full bg-teal-600 hover:bg-teal-700 text-white"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
                  {t(`delivery.action.${next}`) || next}
                </Button>
              )}

              {!next && !isComplete && (
                <div className="text-sm text-muted-foreground">{t('delivery.noNext')}</div>
              )}
            </>
          )}

          {['IN_TRANSIT', 'ARRIVED', 'DELIVERED'].includes(order.delivery?.status || '') && (
            <div className="space-y-1.5 border-t pt-3">
              <Label htmlFor="proof-photo">Proof-of-delivery photo</Label>
              <Input
                id="proof-photo"
                type="file"
                accept="image/*"
                capture="environment"
                className="min-h-12"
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
                    if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Upload failed')
                    toast.success('Proof photo uploaded')
                  } catch (err: any) {
                    toast.error(err.message)
                  } finally {
                    setProofBusy(false)
                    e.target.value = ''
                  }
                }}
              />
              <p className="text-[11px] text-muted-foreground">
                Photo of the parcel at the door / handed over. Stored privately.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="ghost" onClick={() => setView('del-dashboard')}>
              <ArrowLeft className="h-4 w-4" /> {t('common.back')}
            </Button>
          </div>
        </CardContent>
      </Card>
      {order?.id ? <DeliveryColdChain orderId={order.id} /> : null}
    </div>
  )
}
