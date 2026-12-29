'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm, LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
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
import { ErrorState, StatusBadge, Currency } from '@/components/app/common/states'
import { formatPhoneIN } from '@/components/app/common/format-phone'
import { formatINR } from '@/lib/money'
import { AdminHero, HeroStat, RowList, SkeletonRows, AgePill, safeNum, safeArr, RefreshError } from './shared'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { Timeline } from '@/components/design/timeline'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtDate, fmtNumber } from '@/components/app/common/format-date'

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

const STATUS_TONE: Record<string, 'ok' | 'warn' | 'bad' | 'info' | 'muted'> = {
  DELIVERED: 'ok',
  OUT_FOR_DELIVERY: 'info',
  READY_FOR_PICKUP: 'info',
  PREPARING: 'warn',
  CONFIRMED: 'warn',
  REQUESTED: 'warn',
  PHARMACY_RESPONDED: 'warn',
  PRESCRIPTION_VERIFICATION: 'warn',
  CANCELLED: 'bad',
  REJECTED: 'bad',
  FAILED: 'bad',
  REFUNDED: 'muted',
}

export function AdminOrders() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()

  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const viewParams = useAppStore((s) => s.viewParams)
  const [search, setSearch] = React.useState(viewParams.q || '')
  const [visible, setVisible] = React.useState(100)
  const [status, setStatus] = React.useState<string>('all')
  const [total, setTotal] = React.useState(0)
  const [cancelling, setCancelling] = React.useState(false)
  const loadRef = React.useRef(false)
  const cancelRef = React.useRef(false)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Order | null>(null)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/orders')
      const items = safeArr<Order>(data?.items).filter((o) => o && o.id).map((o) => ({
        ...o,
        orderCode: o.orderCode || o.id.slice(0, 8),
        status: o.status || 'REQUESTED',
        totalAmount: safeNum(o.totalAmount), medicineTotal: safeNum(o.medicineTotal),
        deliveryFee: safeNum(o.deliveryFee), platformFee: safeNum(o.platformFee),
        taxAmount: safeNum(o.taxAmount), discountAmount: safeNum(o.discountAmount),
        items: safeArr<OrderItem>(o.items).filter(Boolean).map((it) => ({
          ...it, medicineName: it.medicineName || '—', quantity: safeNum(it.quantity), price: safeNum(it.price),
        })),
        statusHistory: safeArr<StatusHistoryEntry>(o.statusHistory).filter(Boolean),
      }))
      setOrders(items)
      setTotal(safeNum(data?.total, items.length))
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = [...orders]
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .filter((o) => {
    if (status !== 'all' && o.status !== status) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return (o.orderCode || '').toLowerCase().includes(q) || o.id.toLowerCase() === q
        || (o.patient?.user?.name || '').toLowerCase().includes(q)
        || (o.patient?.user?.phone || '').includes(q)
        || (o.pharmacy?.name || '').toLowerCase().includes(q)
        || ((o as any).deliveryAddress || '').toLowerCase().includes(q)
        || ((o as any).items || []).some((it: any) => (it.medicineName || '').toLowerCase().includes(q))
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

  const activeCount = (statusCounts.REQUESTED || 0) + (statusCounts.CONFIRMED || 0) + (statusCounts.PREPARING || 0)
    + (statusCounts.READY_FOR_PICKUP || 0) + (statusCounts.OUT_FOR_DELIVERY || 0)
    + (statusCounts.PHARMACY_RESPONDED || 0) + (statusCounts.PRESCRIPTION_VERIFICATION || 0)

  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.orders.eyebrow')}
        title={t('admin.orders')}
        sub={t('admin4.orders.readOnlyViewOfAllPlatform')}
        value={fmtNumber(activeCount)}
        valueLabel={t('admin4.orders.queueLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('pro3.pharm.totalOrders')} value={orders.length} />
          <HeroStat label={t('order.status.DELIVERED')} value={statusCounts.DELIVERED || 0} sub={orders.length > 0 ? t('admin6.orders.deliveredShare', { pct: Math.round(((statusCounts.DELIVERED || 0) / orders.length) * 100) }) : undefined} />
          <HeroStat label={t('admin4.orders.cancelledFailed')} value={(statusCounts.CANCELLED || 0) + (statusCounts.REJECTED || 0) + (statusCounts.FAILED || 0)} />
          <HeroStat label={t('admin6.orders.loadedValue')} value={<Currency amount={orders.reduce((a, o) => a + o.totalAmount, 0)} />} />
        </div>
      </AdminHero>

      {/* One number set only (48-term audit): the hero strip above
          already carries total / delivered / cancelled-failed /
          loaded value, and the hero value is the active queue — the
          duplicate KPI card row that repeated them is gone. */}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.orders.searchByOrderCodePatientOr')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(100) }}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.orders.searchOrders')}
          />
        </div>
        {/* One status filter only (48-term audit): the 13-option
            select covers every status; the 4-option segmented that
            duplicated it (and silently showed "all" for the other
            9 statuses) is gone. */}
        <Select value={status} onValueChange={(v) => { setStatus(v); setVisible(100) }}>
          <SelectTrigger id="admin-orders-status-filter" className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.orders.filterByStatus')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{t(s.labelKey)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && orders.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {total > orders.length ? (
        <p className="text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">{orders.length} / {total}</p>
      ) : null}
      {loading && orders.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && orders.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind={search || status !== 'all' ? 'search' : 'box'}
          title={search || status !== 'all' ? t('admin4.orders.noMatchingOrders') : t('order.empty')}
          sub={search || status !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.orders.ordersWillAppearHereOncePatients')}
          action={search || status !== 'all' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setStatus('all'); setVisible(100) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
        />
      ) : (
        <>
          <RowList label={t('admin.orders')}>
            {filtered.slice(0, visible).map((o) => (
              <RichRow
                key={o.id}
                icon={o.fulfilmentType === 'PICKUP' ? <Package aria-hidden /> : <Truck aria-hidden />}
                title={o.pharmacy?.name || '—'}
                sub={`${o.patient?.user?.name || '—'} · ${o.orderCode} · ${o.fulfilmentType === 'PICKUP' ? t('order.fulfilment.PICKUP') : t('coupon.category.DELIVERY')}`}
                right={(
                  <span className="flex shrink-0 flex-col items-end gap-1 text-end">
                    <span className="text-lg font-bold tabular-nums text-sw-forest">{formatINR(o.totalAmount)}</span>
                    <span className="flex flex-wrap items-center justify-end gap-1.5">
                      {['DELIVERED','CANCELLED','REJECTED','FAILED','REFUNDED','EXPIRED'].includes(o.status) ? null : <AgePill iso={o.createdAt} t={t} />}
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold ${STATUS_TONE[o.status] === 'ok' ? 'bg-sw-mint text-sw-forest' : STATUS_TONE[o.status] === 'bad' ? 'bg-destructive/10 text-destructive' : STATUS_TONE[o.status] === 'info' ? 'bg-sw-sage text-sw-forest' : 'bg-sw-lime text-sw-forest-deep'}`}>
                        {t(`order.status.${o.status}`) || o.status.replace(/_/g, ' ')}
                      </span>
                    </span>
                    <span className="text-sm tabular-nums text-sw-muted">
                      {o.payment ? t(`order.payment.${o.payment.status}`) || o.payment.status : t('admin4.orders.noPayment')}
                      {' · '}{fmtDate(o.createdAt)}
                    </span>
                  </span>
                )}
                onClick={() => openDetail(o)}
              />
            ))}
          </RowList>
          <p className="text-center text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">
            {Math.min(visible, filtered.length)} / {filtered.length}
          </p>
          {filtered.length > visible && (
            <button type="button" onClick={() => setVisible((v) => v + 100)} className="mx-auto flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest">
              {t('common.viewAll')} ({visible}/{filtered.length})
            </button>
          )}
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 pe-10 text-2xl font-bold tracking-tight text-sw-forest">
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
                <div className="text-end">
                  <div className="text-sm text-sw-muted">{t('order.total')}</div>
                  <div className="text-2xl font-bold tabular-nums tracking-tight text-sw-forest"><Currency amount={selected.totalAmount} /></div>
                </div>
              </div>

              {!['DELIVERED','CANCELLED','REJECTED','FAILED','REFUNDED','EXPIRED'].includes(selected.status) ? (
                <button type="button" disabled={cancelling} aria-busy={cancelling || undefined}
                  onClick={async () => {
                    if (cancelRef.current) return
                    if (!await confirm(`${t('lab.action.cancelOrder')}: ${selected.orderCode}?`, { destructive: true })) return
                    cancelRef.current = true
                    setCancelling(true)
                    try {
                      await api.post(`/orders/${selected.id}/status`, { status: 'CANCELLED' })
                      toast.success(t('order.status.CANCELLED')); setDetailOpen(false); await load()
                    } catch (e) { toast.error(friendlyError(e)) }
                    finally { cancelRef.current = false; setCancelling(false) }
                  }}
                  className="inline-flex min-h-12 items-center rounded-full border border-destructive/40 px-5 text-base font-bold text-destructive disabled:opacity-60">
                  {t('lab.action.cancelOrder')}
                </button>
              ) : null}
              {/* Patient + pharmacy */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5">
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1"><User className="h-3.5 w-3.5" />{t('role.PATIENT')}</div>
                  <div className="text-base font-medium">{selected.patient?.user?.name || '—'}</div>
                  <div className="text-sm text-sw-muted">{selected.patient?.user?.email}</div>
                  {selected.patient?.user?.phone && <div className="text-sm text-sw-muted tabular-nums">{formatPhoneIN(selected.patient.user.phone)}</div>}
                </div>
                <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5">
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1"><Store className="h-3.5 w-3.5" />{t('support.cat.PHARMACY')}</div>
                  <div className="text-base font-medium">{selected.pharmacy?.name || '—'}</div>
                  {selected.pharmacy?.city && <div className="text-sm text-sw-muted">{selected.pharmacy.city}</div>}
                </div>
              </div>

              {/* Items */}
              <div className="rounded-card bg-sw-sage dark:bg-white/5">
                <div className="flex items-center justify-between gap-3 border-b border-sw-hairline px-4 py-3 text-sm font-bold text-sw-muted">
                  <span>{t('admin4.common.medicine')}</span>
                  <span>{t('admin4.orders.qtyPriceSubtotal')}</span>
                </div>
                <ul className="divide-y divide-sw-hairline">
                  {selected.items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                      <span className="min-w-0 flex-1 font-medium text-base text-sw-forest">{it.medicineName}</span>
                      <span className="tabular-nums text-base text-sw-muted">{t('admin4.orders.qtyTimes', { n: it.quantity })} · <Currency amount={it.price} /></span>
                      <span className="tabular-nums text-base font-bold text-sw-forest"><Currency amount={it.price * it.quantity} /></span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Pricing breakdown */}
              <div className="rounded-card border border-sw-hairline p-3 space-y-1 text-base">
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.medicineTotal')}</span><span className="tabular-nums"><Currency amount={selected.medicineTotal} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.deliveryFee')}</span><span className="tabular-nums"><Currency amount={selected.deliveryFee} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('cart.platform')}</span><span className="tabular-nums"><Currency amount={selected.platformFee} /></span></div>
                <div className="flex justify-between"><span className="text-sw-muted">{t('admin4.orders.taxGST')}</span><span className="tabular-nums"><Currency amount={selected.taxAmount} /></span></div>
                {selected.discountAmount > 0 && (
                  <div className="flex justify-between text-sw-olive"><span>{t('cart.discount')}</span><span className="tabular-nums">-<Currency amount={selected.discountAmount} /></span></div>
                )}
                <div className="flex justify-between pt-1 border-t border-sw-hairline font-bold"><span>{t('order.total')}</span><span className="tabular-nums"><Currency amount={selected.totalAmount} /></span></div>
              </div>

              {/* Payment + delivery */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5">
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1"><CreditCard className="h-3.5 w-3.5" />{t('support.cat.PAYMENT')}</div>
                  {selected.payment ? (
                    <div className="text-sm space-y-0.5">
                      <div><span className="text-sw-muted">{t('admin4.orders.method')}</span> {selected.payment.method}</div>
                      <div><span className="text-sw-muted">{t('admin4.analytics.status')}</span> <StatusBadge status={selected.payment.status} /></div>
                      <div><span className="text-sw-muted">{t('admin4.orders.amount')}</span> <Currency amount={selected.payment.amount} /></div>
                      {selected.payment.transactionId && <div className="font-mono text-sm text-sw-muted">{selected.payment.transactionId}</div>}
                    </div>
                  ) : <div className="text-sm text-sw-muted">{t('admin4.orders.noPaymentRecord')}</div>}
                </div>
                <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5">
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1"><Truck className="h-3.5 w-3.5" />{t('coupon.category.DELIVERY')}</div>
                  {selected.delivery ? (
                    <div className="text-sm space-y-0.5">
                      <div><span className="text-sw-muted">{t('admin4.analytics.status')}</span> {selected.delivery.status}</div>
                      {selected.delivery.partnerName && <div><span className="text-sw-muted">{t('admin4.orders.partner')}</span> {selected.delivery.partnerName}</div>}
                      {selected.delivery.etaMinutes != null && <div><span className="text-sw-muted">{t('admin4.fraud.eta')}</span> {safeNum(selected.delivery.etaMinutes)} min</div>}
                    </div>
                  ) : <div className="text-sm text-sw-muted">{t('admin4.orders.noDeliveryRecord')}</div>}
                </div>
              </div>

              {selected.deliveryAddress && (
                <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5">
                  <div className="text-sm font-bold text-sw-muted flex items-center gap-1.5 mb-1"><MapPin className="h-3.5 w-3.5" />{t('cart.address')}</div>
                  <div className="text-base">{selected.deliveryAddress}{selected.deliveryPincode ? ` — ${selected.deliveryPincode}` : ''}</div>
                </div>
              )}

              {/* Status timeline */}
              <div className="rounded-card bg-sw-sage p-4 dark:bg-white/5 sm:p-5">
                <div className="mb-3 flex items-center gap-1.5 text-sm font-bold uppercase tracking-[0.06em] text-sw-muted">
                  <History className="h-4 w-4" aria-hidden="true" />{t('lab.timeline')}
                </div>
                {selected.statusHistory.length === 0 ? (
                  <div className="text-base text-sw-muted">{t('admin4.orders.noStatusChangesRecorded')}</div>
                ) : (
                  <Timeline
                    steps={[...selected.statusHistory].reverse().map((h, idx, arr) => ({
                      label: t(`order.status.${h.status}`) || h.status.replace(/_/g, ' '),
                      sub: [fmtDateTime(h.createdAt), h.notes].filter(Boolean).join(' · '),
                      state: idx === arr.length - 1 ? 'current' as const : 'done' as const,
                    }))}
                  />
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
