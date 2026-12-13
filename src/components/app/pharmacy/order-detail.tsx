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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  ArrowLeft, Truck, Store, Clock, CreditCard, MapPin, RefreshCw, Package,
  CheckCircle2, XCircle, Loader2, Receipt, User, ShieldCheck, FileText, Bike,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { GateStatusBanner } from '@/components/app/common/gate-status'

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
  otp: string | null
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
  REQUESTED: 'bg-[#b7e26b]',
  PHARMACY_RESPONDED: 'bg-[#b7e26b]',
  PRESCRIPTION_VERIFICATION: 'bg-[#8A5A12]',
  CONFIRMED: 'bg-secondary',
  PREPARING: 'bg-secondary',
  READY_FOR_PICKUP: 'bg-secondary',
  OUT_FOR_DELIVERY: 'bg-secondary',
  DELIVERED: 'bg-secondary',
  CANCELLED: 'bg-muted-foreground',
  REJECTED: 'bg-destructive/10',
  FAILED: 'bg-destructive/10',
}

export function PhOrderDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [order, setOrder] = React.useState<Order | null>(null)
  const [prescription, setPrescription] = React.useState<Prescription | null>(null)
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
        } catch {
          setPrescription(null)
        }
      } else {
        setPrescription(null)
      }
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => { load() }, [load])

  const onOrderUpdate = React.useCallback((status: string) => {
    load()
    toast.success(`Order updated: ${t(`order.status.${status}`) || status}`)
  }, [load, t])
  useRealtimeOrder(id, onOrderUpdate)

  // Also refresh on global event
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const changeStatus = async (nextStatus: string, markPaid = false) => {
    setActing(true)
    try {
      await api.post(`/orders/${id}/status`, { status: nextStatus, markPaid })
      toast.success(`Order marked ${nextStatus.toLowerCase().replace(/_/g, ' ')}`)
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
      toast.success(`Prescription ${verdict.toLowerCase()}`)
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
      toast.error(e?.message || 'Gate decision failed')
    } finally {
      setGateActing(false)
    }
  }

  if (!id) return <EmptyState icon={Package} title="No order selected" actionLabel={t('common.back')} onAction={() => setView('ph-orders')} />
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!order) return <EmptyState icon={Package} title="Order not found" actionLabel={t('common.back')} onAction={() => setView('ph-orders')} />

  const isMine = !pharmacyId || order.pharmacy?.id === pharmacyId
  const rxPending = order.prescriptionId && (!prescription || prescription.status === 'UPLOADED')

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <button
          onClick={() => setView('ph-orders')}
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
            <span className="inline-flex items-center gap-1">
              <User className="h-3 w-3" /> {order.patient?.user?.name || 'Patient'}
            </span>
          </div>
        </CardContent>
      </Card>

      <GateStatusBanner gateStatus={order.gateStatus} />
      {order.gateStatus === 'PENDING' && (
        <Card>
          <CardContent className="p-4 flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px] text-sm">{t('gate.pendingNote')}</div>
            <input
              value={gateReason}
              onChange={(e) => setGateReason(e.target.value)}
              placeholder={t('lic.reason')}
              aria-label={t('lic.reason')}
              className="min-h-12 flex-1 min-w-[180px] rounded-md border border-input bg-background px-3 text-sm"
            />
            <Button className="min-h-12 px-5" disabled={gateActing} onClick={() => decideGate('APPROVE')}>
              {gateActing && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('gate.approve')}
            </Button>
            <Button variant="destructive" className="min-h-12 px-5" disabled={gateActing} onClick={() => decideGate('REJECT')}>
              {t('gate.reject')}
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
                    <TableHead>Medicine</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="font-medium text-sm">
                        {it.medicineName}
                        {it.medicine?.prescriptionRequired && (
                          <Badge variant="outline" className="ml-1 text-[13px] text-destructive bg-destructive/10 border-destructive/40 px-1 py-0">Rx</Badge>
                        )}
                      </TableCell>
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
                <div className="flex justify-between text-success">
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
              <Loader2 className="h-4 w-4 text-primary" />
              Status timeline
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(!order.statusHistory || order.statusHistory.length === 0) ? (
              <EmptyState icon={Clock} title="No status history yet" />
            ) : (
              <ol className="relative space-y-3 ml-2 max-h-80 overflow-y-auto pr-1">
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
                        <div className="text-[13px] text-muted-foreground">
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
        {/* Patient info */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <User className="h-4 w-4 text-primary" />
              Patient
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Name</span>
              <span className="font-medium">{order.patient?.user?.name || '—'}</span>
            </div>
            {order.patient?.user?.phone && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Phone</span>
                <span className="font-medium">{order.patient.user.phone}</span>
              </div>
            )}
            {(order.deliveryAddress || order.patient?.address) && (
              <div>
                <div className="text-muted-foreground text-xs flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> Address
                </div>
                <div className="mt-0.5">{order.deliveryAddress || order.patient?.address}</div>
                {(order.deliveryPincode || order.patient?.pincode) && (
                  <div className="text-xs text-muted-foreground mt-0.5">
                    Pincode: {order.deliveryPincode || order.patient?.pincode}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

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
                  <span className="text-muted-foreground">Method</span>
                  <span className="font-medium">{t(`cart.method.${order.payment.method}`) || order.payment.method}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <StatusBadge status={order.payment.status} label={t(`order.payment.${order.payment.status}`) || order.payment.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Amount</span>
                  <span className="font-medium"><Currency amount={order.payment.amount} /></span>
                </div>
                {order.payment.transactionId && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Txn ID</span>
                    <span className="font-mono text-xs">{order.payment.transactionId}</span>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">No payment record.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Delivery info */}
      {order.fulfilmentType === 'DELIVERY' && order.delivery && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" />
              Delivery
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Partner</span>
              <span className="font-medium">{order.delivery.partnerName || 'Auto-assigned'}</span>
            </div>
            {order.delivery.partnerPhone && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Phone</span>
                <span className="font-medium">{order.delivery.partnerPhone}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">Status</span>
              <StatusBadge status={order.delivery.status} />
            </div>
            {order.delivery.etaMinutes != null && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">ETA</span>
                <span className="font-medium">{order.delivery.etaMinutes} min</span>
              </div>
            )}
            {order.delivery.otp && (
              <div className="rounded-md bg-secondary text-success border border-border px-3 py-2 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" />
                <div>
                  <div className="text-[13px] text-success">Delivery OTP</div>
                  <div className="font-mono text-lg font-semibold tracking-wider">{order.delivery.otp}</div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Prescription verification card */}
      {order.prescriptionId && prescription && (
        <Card className={rxPending ? 'border-border' : ''}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              Prescription verification
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-sm font-medium">{prescription.doctorName || 'Unknown doctor'}</div>
                {prescription.issuedAt && (
                  <div className="text-xs text-muted-foreground">
                    Issued {new Date(prescription.issuedAt).toLocaleDateString()}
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
                className="block rounded-md border border-dashed border-border p-2.5 text-sm text-primary hover:bg-accent transition"
              >
                View prescription document ↗
              </a>
            )}

            {prescription.items?.length > 0 && (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Medicine</TableHead>
                      <TableHead>Strength</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {prescription.items.map((it) => (
                      <TableRow key={it.id}>
                        <TableCell className="font-medium text-sm">{it.medicineName}</TableCell>
                        <TableCell className="text-sm">{it.strength || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{it.quantity ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {prescription.notes && (
              <div className="text-sm rounded-md bg-muted/40 px-3 py-2">
                <span className="text-xs text-muted-foreground">{t('rx.notes')}: </span>
                {prescription.notes}
              </div>
            )}

            {rxPending && isMine && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => verifyRx('REJECTED')}
                  disabled={verifying}
                >
                  {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                  Reject prescription
                </Button>
                <Button size="sm" onClick={() => verifyRx('VERIFIED')} disabled={verifying}>
                  {verifying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Verify prescription
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Status action buttons */}
      {isMine && (
        <div className="flex flex-wrap gap-2 pt-1">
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
              <Button
                onClick={() => changeStatus('CONFIRMED', true)}
                disabled={acting}
              >
                {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {t('phdash.acceptOrder')}
              </Button>
            </>
          )}
          {order.status === 'CONFIRMED' && (
            <Button onClick={() => changeStatus('PREPARING')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Package className="h-4 w-4" />}
              {t('phdash.markPreparing')}
            </Button>
          )}
          {order.status === 'PREPARING' && (
            <>
              {order.fulfilmentType === 'PICKUP' ? (
                <Button onClick={() => changeStatus('READY_FOR_PICKUP')} disabled={acting}>
                  {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Store className="h-4 w-4" />}
                  {t('phdash.markReady')}
                </Button>
              ) : (
                <>
                  <Button onClick={() => changeStatus('READY_FOR_PICKUP')} disabled={acting}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Store className="h-4 w-4" />}
                    {t('phdash.markReady')}
                  </Button>
                  <Button onClick={() => changeStatus('OUT_FOR_DELIVERY')} disabled={acting}>
                    {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bike className="h-4 w-4" />}
                    {t('phdash.markDispatched')}
                  </Button>
                </>
              )}
            </>
          )}
          {order.status === 'READY_FOR_PICKUP' && (
            <Button onClick={() => changeStatus('OUT_FOR_DELIVERY')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
              {t('phdash.markDispatched')}
            </Button>
          )}
          {order.status === 'OUT_FOR_DELIVERY' && (
            <Button onClick={() => changeStatus('DELIVERED')} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t('phdash.markDelivered')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setView('ph-orders')}>
            {t('common.back')}
          </Button>
        </div>
      )}

      <div className="text-[13px] text-muted-foreground flex items-center gap-1 pt-1">
        <Receipt className="h-3 w-3" /> Order updates live when you change status.
      </div>

      {/* Reject confirm */}
      <AlertDialog open={rejectConfirm} onOpenChange={setRejectConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this order?</AlertDialogTitle>
            <AlertDialogDescription>
              {order.orderCode} — This will cancel the order and refund the patient. The action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { setRejectConfirm(false); changeStatus('REJECTED') }}
            >
              <XCircle className="h-4 w-4" />
              Reject order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
