'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { usePharmacyOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag, Truck, Store, Clock, MoreHorizontal, CreditCard, RefreshCw,
  CheckCircle2, XCircle, Loader2, User, Package,
} from 'lucide-react'
import {
  ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import {
  AgePill, AvatarStack, EmptyArt, PanelHead, Segmented, SkeletonRows, StatHero,
  dailyBuckets, fmtDateTime, rise, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { useInFlightGuard } from './pharmacy-utils'

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
}

interface Payment {
  id: string
  method: string
  status: string
}

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  payment: Payment | null
  patient?: { user?: { name: string } } | null
  gateStatus?: string | null
}

type Filter = 'all' | 'new' | 'inprogress' | 'completed'

const NEW_STATUSES = ['REQUESTED', 'PHARMACY_RESPONDED', 'PRESCRIPTION_VERIFICATION']
const IN_PROGRESS_STATUSES = ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']
const COMPLETED_STATUSES = ['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED']

export function PhOrders() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  // React Query (partition F): cached, abortable, invalidated on status change.
  const ordersQuery = usePharmacyOrders<{ items: Order[] }>(pharmacyId)
  const orders = ordersQuery.data?.items ?? []
  const loading = ordersQuery.isLoading
  const error = ordersQuery.error ? friendlyError(ordersQuery.error) : null
  const [filter, setFilter] = React.useState<Filter>('all')
  const [acting, setActing] = React.useState<string | null>(null)
  const guard = useInFlightGuard()
  const [rejectConfirm, setRejectConfirm] = React.useState<Order | null>(null)
  const [rejectReason, setRejectReason] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [visible, setVisible] = React.useState(24)
  React.useEffect(() => { setVisible(24) }, [filter, search])

  const load = React.useCallback(() => { void ordersQuery.refetch() }, [ordersQuery])

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const changeStatus = async (order: Order, nextStatus: string, notes?: string) => {
    if (!guard.acquire(`order:${order.id}`)) return
    setActing(order.id)
    try {
      await api.post(`/orders/${order.id}/status`, { status: nextStatus, ...(notes ? { notes } : {}) })
      toast.success(t('pro3.pharm.orderStatusToast', { status: nextStatus === 'CONFIRMED' ? t('pro3.pharm.accepted') : nextStatus.toLowerCase().replace(/_/g, ' ') }))
      load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setActing(null); guard.release(`order:${order.id}`)
    }
  }

  const gateQueue = orders.filter((o) => o.gateStatus === 'PENDING')

  const filtered = orders.filter((o) => {
    if (filter === 'new' && !NEW_STATUSES.includes(o.status)) return false
    if (filter === 'inprogress' && !IN_PROGRESS_STATUSES.includes(o.status)) return false
    if (filter === 'completed' && !COMPLETED_STATUSES.includes(o.status)) return false
    const q = search.trim().toLowerCase()
    if (q) {
      const hay = `${o.orderCode} ${o.patient?.user?.name || ''} ${(o.items || []).map((i) => i.medicineName).join(' ')}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.ordersEyebrow')}
        title={t('pro3.pharm.ordersTitle')}
        accent={t('pro3.pharm.ordersAccent')}
        sub={t('pro3.pharm.ordersHint')}
        actions={
          <Button className="rounded-full" variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading || ordersQuery.isFetching} aria-busy={loading || ordersQuery.isFetching || undefined}>
            <RefreshCw className={loading || ordersQuery.isFetching ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      {gateQueue.length > 0 && (
        <div className="ph-rowcard space-y-3 rounded-[20px] border border-sw-lime bg-sw-mint p-5 text-sw-forest" role="alert">
          <div className="text-lg font-bold">{t('gate.queueTitle')} ({gateQueue.length})</div>
          <div className="flex flex-wrap gap-2">
            {gateQueue.map((o) => (
              <Button
                key={o.id}
                variant="outline"
                className="rounded-full min-h-12 bg-sw-card"
                onClick={() => setView('ph-order-detail', { id: o.id })}
              >
                {o.orderCode} • {t('gate.PENDING')}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="ph-toolbar">
      <Segmented
        className="ph-tabs"
        value={filter}
        onChange={(v) => setFilter(v as Filter)}
        options={[
          { value: 'all', label: t('pro3.pharm.filterAll'), badge: orders.length },
          { value: 'new', label: t('pro3.pharm.filterNew'), badge: orders.filter((o) => NEW_STATUSES.includes(o.status)).length },
          { value: 'inprogress', label: t('pro3.pharm.filterInProgress'), badge: orders.filter((o) => IN_PROGRESS_STATUSES.includes(o.status)).length },
          { value: 'completed', label: t('pro3.pharm.filterCompleted'), badge: orders.filter((o) => COMPLETED_STATUSES.includes(o.status)).length },
        ]}
      />

      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={t('fix3.searchOrders')}
        aria-label={t('fix3.searchOrders')}
        enterKeyHint="search"
        className="ph-toolbar-search min-h-14 rounded-full bg-sw-card px-5 text-base"
      />
      </div>

      {loading ? (
        <SkeletonRows label={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt kind="orders" title={t('pro3.pharm.noOrders')} sub={t('pro3.pharm.noOrdersHint')} />
      ) : (
<div className="space-y-4">
        <div className="ph-listhead" aria-live="polite">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-forest" />
          <span className="ph-listhead-title text-sw-forest">{t('pro3.pharm.ordersTitle')}</span>
          <span className="ph-listhead-count bg-sw-mint text-sw-forest">{filtered.length}</span>
          {orders.length >= 100 && <span className="text-sm font-semibold text-sw-muted">{t('pharmv7.list.cappedLatest', { n: orders.length })}</span>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {filtered.slice(0, visible).map((o, idx) => {
            const itemsCount = (o.items || []).length
            const isNew = o.status === 'REQUESTED'
            return (
              <Card
                key={o.id}
                style={rise(idx).style}
                className={`pressable relative motion-safe:animate-slide-up-fade min-w-0 rounded-[20px] bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)] transition-[color,background-color,border-color,transform] duration-150 ease-out hover:bg-sw-sage motion-safe:active:scale-[0.99] ${isNew && urgencyTone(o.createdAt, true) === 'danger' ? 'border-destructive/60 shadow-[inset_0_0_0_1px_var(--destructive)]' : isNew ? 'border-sw-olive shadow-[inset_0_0_0_1px_var(--sw-olive)]' : 'border-sw-hairline hover:border-sw-olive/50'}`}
              >
                <CardContent className="space-y-3 p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-lg font-semibold text-sw-forest">
                        <button type="button" onClick={() => setView('ph-order-detail', { id: o.id })} aria-label={`${t('common.viewDetails')} ${o.orderCode} — ${t(`order.status.${o.status}`)}`} className="min-w-0 break-words cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{o.orderCode}</button>
                        {isNew && (
                          <span className="ph-tag bg-sw-lime text-sw-forest">
                            {t('pro3.pharm.filterNew')}
                          </span>
                        )}
                        <AgePill t={t} iso={o.createdAt} open={NEW_STATUSES.includes(o.status)} />
                      </div>
                      <div className="text-sm text-sw-muted flex items-center gap-1 mt-0.5">
                        <User className="h-4 w-4 shrink-0" aria-hidden />
                        {o.patient?.user?.name || t('pro3.pharm.patient')} • {t.plural('pro3.pharm.itemCount', itemsCount, { n: itemsCount })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      <button type="button" className="ph-menu-btn" onClick={() => setView('ph-order-detail', { id: o.id })} aria-label={`${t('common.viewDetails')} ${o.orderCode}`}>
                        <MoreHorizontal className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  </div>

                  <div className="ph-desc line-clamp-2">
                    {(o.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-4 w-4 shrink-0" aria-hidden /> {fmtDateTime(o.createdAt)}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      {o.fulfilmentType === 'DELIVERY' ? (
                        <><Truck className="h-4 w-4 shrink-0" aria-hidden /> {t('order.fulfilment.DELIVERY')}</>
                      ) : (
                        <><Store className="h-4 w-4 shrink-0" aria-hidden /> {t('order.fulfilment.PICKUP')}</>
                      )}
                    </span>
                    {o.payment && (
                      <span className="inline-flex items-center gap-0.5">
                        <CreditCard className="h-4 w-4 shrink-0" aria-hidden />
                        {t(`order.payment.${o.payment.status}`) || o.payment.status}
                      </span>
                    )}
                    {o.gateStatus && o.gateStatus !== 'NOT_REQUIRED' && (
                      <StatusBadge status={o.gateStatus} label={t(`gate.${o.gateStatus}`)} />
                    )}
                  </div>

                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-sw-hairline pt-3">
                    <span className="flex items-center gap-2">
                      <AvatarStack names={[o.patient?.user?.name || t('pro3.pharm.patient')]} />
                      <span className="ph-amount text-sw-forest"><Currency amount={o.totalAmount} /></span>
                    </span>
                    {!isNew && (
                      <Button variant="outline" size="sm" className="rounded-full font-bold" onClick={(e) => { e.stopPropagation(); setView('ph-order-detail', { id: o.id }) }} aria-label={`${t('common.viewDetails')} ${o.orderCode}`}>
                        {t('common.viewDetails')}
                      </Button>
                    )}
                    {isNew && (
                      <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="outline"
                          className="rounded-full font-bold text-destructive hover:bg-destructive/10"
                          onClick={(e) => { e.stopPropagation(); setRejectConfirm(o) }}
                          disabled={acting === o.id}
                          aria-label={t('pro3.pharm.rejectOrderAria', { code: o.orderCode })}
                        >
                          {acting === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                          {t('phdash.rejectOrder')}
                        </Button>
                        <Button
                          arrowChip
                          className="rounded-full flex-1 justify-between font-bold sm:flex-none"
                          onClick={(e) => { e.stopPropagation(); changeStatus(o, 'CONFIRMED') }}
                          disabled={acting === o.id}
                          aria-label={t('pro3.pharm.acceptOrderAria', { code: o.orderCode })}
                        >
                          {acting === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                          {t('phdash.acceptOrder')}
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
        {visible < filtered.length && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <p className="text-sm font-semibold tabular-nums text-sw-muted">{t('pub.dir.showing', { shown: visible, total: filtered.length })}</p>
            <Button variant="outline" className="rounded-full min-h-12 px-6 font-bold" onClick={() => setVisible((v) => v + 24)}>{t('pub.dir.loadMore')}</Button>
          </div>
        )}
        </div>
      )}

      {/* Reject confirmation */}
      <AlertDialog open={!!rejectConfirm} onOpenChange={(o) => !o && setRejectConfirm(null)}>
        <AlertDialogContent className="ph-sec ph-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('pro3.pharm.rejectOrderTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('pro3.pharm.rejectOrderBody', { code: rejectConfirm?.orderCode ?? '' })}
            </AlertDialogDescription>
            <div className="space-y-2 pt-2">
              <Label htmlFor="reject-reason" className="text-base font-bold text-sw-forest">{t('fix3.rejectReason')} *</Label>
              <Input id="reject-reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="min-h-14 rounded-full px-5 text-base" />
              {!rejectReason.trim() && <p className="text-base font-semibold text-destructive">{t('fix3.rejectReasonRequired')}</p>}
            </div>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base font-bold">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-12 rounded-full bg-destructive px-5 text-base font-bold text-destructive-foreground hover:bg-destructive/90"
              disabled={!rejectReason.trim()}
              onClick={() => {
                if (rejectConfirm && rejectReason.trim()) changeStatus(rejectConfirm, 'REJECTED', rejectReason.trim())
                setRejectConfirm(null)
                setRejectReason('')
              }}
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
