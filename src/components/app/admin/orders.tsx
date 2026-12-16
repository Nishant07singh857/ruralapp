'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  ShoppingBag, RefreshCw, Search, Calendar, Store, User, Truck, Package,
  CreditCard, MapPin, History, Clock,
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
  mrp?: number | null
}

interface Payment {
  id: string
  amount: number
  method: string
  status: string
  transactionId?: string | null
}

interface Delivery {
  id: string
  partnerName?: string | null
  partnerPhone?: string | null
  status: string
  etaMinutes?: number | null
  // No otp field: the delivery OTP is the patient's secret, never sent to admin.
}

interface StatusHistoryEntry {
  id: string
  status: string
  notes?: string | null
  createdAt: string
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
  deliveryAddress?: string | null
  deliveryPincode?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
  items: OrderItem[]
  patient?: { id: string; user?: { name: string; email?: string; phone?: string | null } | null } | null
  pharmacy?: { id: string; name: string; city?: string | null } | null
  payment?: Payment | null
  delivery?: Delivery | null
  statusHistory: StatusHistoryEntry[]
}

const STATUS_OPTIONS = [
  { value: 'all', labelKey: 'admin4.orders.allStatuses' },
  { value: 'REQUESTED', labelKey: 'order.status.REQUESTED' },
  { value: 'PHARMACY_RESPONDED', labelKey: 'order.status.PHARMACY_RESPONDED' },
  { value: 'PRESCRIPTION_VERIFICATION', labelKey: 'order.status.PRESCRIPTION_VERIFICATION' },
  { value: 'CONFIRMED', labelKey: 'order.status.CONFIRMED' },
  { value: 'PREPARING', labelKey: 'order.status.PREPARING' },
  { value: 'READY_FOR_PICKUP', labelKey: 'order.status.READY_FOR_PICKUP' },
  { value: 'OUT_FOR_DELIVERY', labelKey: 'order.status.OUT_FOR_DELIVERY' },
  { value: 'DELIVERED', labelKey: 'order.status.DELIVERED' },
  { value: 'CANCELLED', labelKey: 'order.status.CANCELLED' },
  { value: 'REJECTED', labelKey: 'order.status.REJECTED' },
  { value: 'FAILED', labelKey: 'order.status.FAILED' },
  { value: 'REFUNDED', labelKey: 'order.payment.REFUNDED' },
]

export function AdminOrders() {
  const t = useT()

  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState<string>('all')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Order | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/orders')
      setOrders(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = orders.filter((o) => {
    if (status !== 'all' && o.status !== status) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return o.orderCode.toLowerCase().includes(q)
        || (o.patient?.user?.name || '').toLowerCase().includes(q)
        || (o.pharmacy?.name || '').toLowerCase().includes(q)
    }
    return true
  })

  const openDetail = (o: Order) => {
    setSelected(o)
    setDetailOpen(true)
  }

  const statusCounts = React.useMemo(() => {
    const m: Record<string, number> = {}
    for (const o of orders) m[o.status] = (m[o.status] || 0) + 1
    return m
  }, [orders])

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.orders.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('admin.orders')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.orders.readOnlyViewOfAllPlatform')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-6xl font-medium tabular-nums tracking-tight text-sw-forest">{(statusCounts.REQUESTED || 0) + (statusCounts.CONFIRMED || 0) + (statusCounts.PREPARING || 0) + (statusCounts.READY_FOR_PICKUP || 0) + (statusCounts.OUT_FOR_DELIVERY || 0) + (statusCounts.PHARMACY_RESPONDED || 0) + (statusCounts.PRESCRIPTION_VERIFICATION || 0)}</span><span className="text-lg text-sw-muted">{t('admin4.orders.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Summary tiles */}
      {!loading && !error && orders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-sage"><div className="text-[13px] text-sw-muted">{t('pro3.pharm.totalOrders')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{orders.length}</div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest"><div className="text-[13px] font-medium">{t('order.status.DELIVERED')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{statusCounts.DELIVERED || 0}</div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-sw-mint text-sw-forest"><div className="text-[13px] font-medium">{t('support.status.IN_PROGRESS')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">
            {(statusCounts.REQUESTED || 0) + (statusCounts.CONFIRMED || 0) + (statusCounts.PREPARING || 0) + (statusCounts.READY_FOR_PICKUP || 0) + (statusCounts.OUT_FOR_DELIVERY || 0) + (statusCounts.PHARMACY_RESPONDED || 0) + (statusCounts.PRESCRIPTION_VERIFICATION || 0)}
          </div></CardContent></Card>
          <Card className="overflow-hidden py-0"><CardContent className="p-5 bg-destructive/10 text-destructive"><div className="text-[13px] font-medium">{t('admin4.orders.cancelledFailed')}</div><div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{(statusCounts.CANCELLED || 0) + (statusCounts.REJECTED || 0) + (statusCounts.FAILED || 0)}</div></CardContent></Card>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.orders.searchByOrderCodePatientOr')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.orders.searchOrders')}
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.orders.filterByStatus')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{t(s.labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={search || status !== 'all' ? t('admin4.orders.noMatchingOrders') : t('order.empty')}
          message={search || status !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.orders.ordersWillAppearHereOncePatients')}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, 100).map((o) => (
              <Card
                key={o.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(o)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(o)}
                className="pressable cursor-pointer transition-colors hover:border-sw-olive/60 hover:bg-sw-sage/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                <CardContent className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="break-all font-mono text-[13px] font-medium text-sw-muted">{o.orderCode}</div>
                      <div className="break-words text-lg font-semibold text-sw-forest">{o.pharmacy?.name || '—'}</div>
                    </div>
                    <StatusBadge status={o.status} />
                  </div>
                  <div className="text-[13px] text-sw-muted space-y-0.5">
                    <div className="flex items-center gap-1"><User className="h-3 w-3" />{o.patient?.user?.name || '—'}</div>
                    <div className="flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(o.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="flex items-center justify-between text-base pt-1.5 border-t border-sw-hairline">
                    <span className="text-sw-muted inline-flex items-center gap-1">
                      {o.fulfilmentType === 'PICKUP' ? <><Package className="h-3.5 w-3.5" />{t('order.fulfilment.PICKUP')}</> : <><Truck className="h-3.5 w-3.5" />{t('coupon.category.DELIVERY')}</>}
                    </span>
                    <span className="flex items-center gap-2">
                      {o.payment ? <StatusBadge status={o.payment.status} /> : <span className="text-[13px] text-sw-muted">{t('admin4.orders.noPayment')}</span>}
                      <span className="text-lg font-semibold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></span>
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-[1.75rem] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-medium tracking-tight text-sw-forest">
              <ShoppingBag className="h-5 w-5 text-sw-olive" />
              <span className="font-mono text-base">{selected?.orderCode}</span>
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">{t('admin4.orders.fullOrderDetailsIncludingItemsPayment')}</DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              {/* Status + summary */}
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <Badge variant="outline" className="bg-sw-sage">
                    {selected.fulfilmentType === 'PICKUP' ? <><Package className="h-3 w-3 me-1" />{t('order.fulfilment.PICKUP')}</> : <><Truck className="h-3 w-3 me-1" />{t('coupon.category.DELIVERY')}</>}
                  </Badge>
                </div>
                <div className="text-right">
                  <div className="text-[13px] text-sw-muted">{t('order.total')}</div>
                  <div className="text-3xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={selected.totalAmount} /></div>
                </div>
              </div>

              {/* Patient + pharmacy */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-1"><User className="h-3.5 w-3.5" />{t('role.PATIENT')}</div>
                  <div className="text-base font-medium">{selected.patient?.user?.name || '—'}</div>
                  <div className="text-[13px] text-sw-muted">{selected.patient?.user?.email}</div>
                  {selected.patient?.user?.phone && <div className="text-[13px] text-sw-muted">{selected.patient.user.phone}</div>}
                </div>
                <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-1"><Store className="h-3.5 w-3.5" />{t('support.cat.PHARMACY')}</div>
                  <div className="text-base font-medium">{selected.pharmacy?.name || '—'}</div>
                  {selected.pharmacy?.city && <div className="text-[13px] text-sw-muted">{selected.pharmacy.city}</div>}
                </div>
              </div>

              {/* Items */}
              <div className="rounded-[1.25rem] border border-sw-hairline">
                <div className="flex items-center justify-between gap-3 border-b border-sw-hairline px-4 py-3 text-[13px] font-semibold text-sw-muted">
                  <span>{t('admin4.common.medicine')}</span>
                  <span>{t('admin4.orders.qtyPriceSubtotal')}</span>
                </div>
                <ul className="divide-y divide-sw-hairline">
                  {selected.items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                      <span className="min-w-0 flex-1 font-medium text-base text-sw-forest">{it.medicineName}</span>
                      <span className="tabular-nums text-base text-sw-muted">{t('admin4.orders.qtyTimes', { n: it.quantity })} · <Currency amount={it.price} /></span>
                      <span className="tabular-nums text-base font-semibold text-sw-forest"><Currency amount={it.price * it.quantity} /></span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Pricing breakdown */}
              <div className="rounded-[1.25rem] border border-sw-hairline p-3 space-y-1 text-base">
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.medicineTotal')}</span><span className="tabular-nums"><Currency amount={selected.medicineTotal} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.deliveryFee')}</span><span className="tabular-nums"><Currency amount={selected.deliveryFee} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('cart.platform')}</span><span className="tabular-nums"><Currency amount={selected.platformFee} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.taxGST')}</span><span className="tabular-nums"><Currency amount={selected.taxAmount} /></span></div>
                {selected.discountAmount > 0 && (
                  <div className="flex justify-between text-sw-olive"><span>{t('cart.discount')}</span><span className="tabular-nums">-<Currency amount={selected.discountAmount} /></span></div>
                )}
                <div className="flex justify-between pt-1 border-t border-sw-hairline font-semibold"><span>{t('order.total')}</span><span className="tabular-nums"><Currency amount={selected.totalAmount} /></span></div>
              </div>

              {/* Payment + delivery */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-1"><CreditCard className="h-3.5 w-3.5" />{t('support.cat.PAYMENT')}</div>
                  {selected.payment ? (
                    <div className="text-[13px] space-y-0.5">
                      <div><span className="text-sw-muted">{t('admin4.orders.method')}</span> {selected.payment.method}</div>
                      <div><span className="text-sw-muted">{t('admin4.analytics.status')}</span> <StatusBadge status={selected.payment.status} /></div>
                      <div><span className="text-sw-muted">{t('admin4.orders.amount')}</span> <Currency amount={selected.payment.amount} /></div>
                      {selected.payment.transactionId && <div className="font-mono text-[13px] text-sw-muted">{selected.payment.transactionId}</div>}
                    </div>
                  ) : <div className="text-[13px] text-sw-muted">{t('admin4.orders.noPaymentRecord')}</div>}
                </div>
                <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-1"><Truck className="h-3.5 w-3.5" />{t('coupon.category.DELIVERY')}</div>
                  {selected.delivery ? (
                    <div className="text-[13px] space-y-0.5">
                      <div><span className="text-sw-muted">{t('admin4.analytics.status')}</span> {selected.delivery.status}</div>
                      {selected.delivery.partnerName && <div><span className="text-sw-muted">{t('admin4.orders.partner')}</span> {selected.delivery.partnerName}</div>}
                      {selected.delivery.etaMinutes != null && <div><span className="text-sw-muted">{t('admin4.fraud.eta')}</span> {selected.delivery.etaMinutes} min</div>}
                    </div>
                  ) : <div className="text-[13px] text-sw-muted">{t('admin4.orders.noDeliveryRecord')}</div>}
                </div>
              </div>

              {selected.deliveryAddress && (
                <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                  <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-1"><MapPin className="h-3.5 w-3.5" />{t('cart.address')}</div>
                  <div className="text-base">{selected.deliveryAddress}{selected.deliveryPincode ? ` — ${selected.deliveryPincode}` : ''}</div>
                </div>
              )}

              {/* Status timeline */}
              <div className="rounded-[1.25rem] border border-sw-hairline p-4">
                <div className="text-[13px] font-semibold text-sw-muted flex items-center gap-1.5 mb-2"><History className="h-3.5 w-3.5" />{t('lab.timeline')}</div>
                {selected.statusHistory.length === 0 ? (
                  <div className="text-[13px] text-sw-muted">{t('admin4.orders.noStatusChangesRecorded')}</div>
                ) : (
                  <ol className="relative ms-2 space-y-3 border-s border-sw-hairline">
                    {selected.statusHistory.map((h, idx) => (
                      <li key={h.id} className="relative ms-4">
                        <span className="absolute -start-[23px] top-1.5 size-3.5 rounded-full border-2 border-sw-card bg-sw-lime ring-1 ring-sw-olive" aria-hidden="true" />
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge status={h.status} />
                          <span className="text-[13px] text-sw-muted inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(h.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {h.notes && <div className="text-[13px] text-sw-muted mt-1">{h.notes}</div>}
                        {idx === 0 && <div className="text-[13px] text-sw-muted mt-0.5">{t('admin4.orders.latest')}</div>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
