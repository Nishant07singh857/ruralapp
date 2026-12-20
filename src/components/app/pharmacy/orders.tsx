'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { usePharmacyOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag, Truck, Store, Clock, ChevronRight, CreditCard, RefreshCw,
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
  AgePill, EmptyArt, PanelHead, Segmented, SkeletonRows, StatHero,
  dailyBuckets, fmtDateTime, rise, urgencyTone,
} from './ui'
import { friendlyError } from '@/lib/friendly-error'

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
  const [rejectConfirm, setRejectConfirm] = React.useState<Order | null>(null)

  const load = React.useCallback(() => { void ordersQuery.refetch() }, [ordersQuery])

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const changeStatus = async (order: Order, nextStatus: string) => {
    setActing(order.id)
    try {
      await api.post(`/orders/${order.id}/status`, { status: nextStatus })
      toast.success(t('pro3.pharm.orderStatusToast', { status: nextStatus === 'CONFIRMED' ? t('pro3.pharm.accepted') : nextStatus.toLowerCase().replace(/_/g, ' ') }))
      load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setActing(null)
    }
  }

  const gateQueue = orders.filter((o) => o.gateStatus === 'PENDING')

  const filtered = orders.filter((o) => {
    if (filter === 'new') return NEW_STATUSES.includes(o.status)
    if (filter === 'inprogress') return IN_PROGRESS_STATUSES.includes(o.status)
    if (filter === 'completed') return COMPLETED_STATUSES.includes(o.status)
    return true
  })

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <PanelHead
        eyebrow={t('pro3.pharm.ordersEyebrow')}
        title={t('pro3.pharm.ordersTitle')}
        accent={t('pro3.pharm.ordersAccent')}
        sub={t('pro3.pharm.ordersHint')}
        actions={
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      {gateQueue.length > 0 && (
        <div className="space-y-3 rounded-card border border-sw-lime bg-sw-mint p-5 text-sw-forest" role="alert">
          <div className="text-lg font-bold">{t('gate.queueTitle')} ({gateQueue.length})</div>
          <div className="flex flex-wrap gap-2">
            {gateQueue.map((o) => (
              <Button
                key={o.id}
                variant="outline"
                className="min-h-12 bg-sw-card"
                onClick={() => setView('ph-order-detail', { id: o.id })}
              >
                {o.orderCode} • {t('gate.PENDING')}
              </Button>
            ))}
          </div>
        </div>
      )}

      <Segmented
        value={filter}
        onChange={(v) => setFilter(v as Filter)}
        options={[
          { value: 'all', label: t('pro3.pharm.filterAll'), badge: orders.length },
          { value: 'new', label: t('pro3.pharm.filterNew'), badge: orders.filter((o) => NEW_STATUSES.includes(o.status)).length },
          { value: 'inprogress', label: t('pro3.pharm.filterInProgress'), badge: orders.filter((o) => IN_PROGRESS_STATUSES.includes(o.status)).length },
          { value: 'completed', label: t('pro3.pharm.filterCompleted'), badge: orders.filter((o) => COMPLETED_STATUSES.includes(o.status)).length },
        ]}
      />

      {loading ? (
        <SkeletonRows label={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt kind="orders" title={t('pro3.pharm.noOrders')} sub={t('pro3.pharm.noOrdersHint')} />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtered.map((o, idx) => {
            const itemsCount = (o.items || []).length
            const isNew = o.status === 'REQUESTED'
            return (
              <Card
                key={o.id}
                onClick={() => setView('ph-order-detail', { id: o.id })}
                style={rise(idx).style}
                className={`pressable motion-safe:animate-slide-up-fade min-w-0 cursor-pointer rounded-card bg-sw-card shadow-none transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage motion-safe:active:scale-[0.99] ${isNew && urgencyTone(o.createdAt, true) === 'danger' ? 'border-destructive/60 shadow-[inset_0_0_0_1px_var(--destructive)]' : isNew ? 'border-sw-olive shadow-[inset_0_0_0_1px_var(--sw-olive)]' : 'border-sw-hairline hover:border-sw-olive/50'}`}
              >
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-lg font-bold text-sw-forest">
                        <span className="min-w-0 break-words">{o.orderCode}</span>
                        {isNew && (
                          <span className="rounded-full bg-sw-lime px-3 py-1 text-sm font-semibold text-sw-forest">
                            {t('pro3.pharm.filterNew')}
                          </span>
                        )}
                        <AgePill t={t} iso={o.createdAt} open={NEW_STATUSES.includes(o.status)} />
                      </div>
                      <div className="text-sm text-sw-muted flex items-center gap-1 mt-0.5">
                        <User className="h-4 w-4 shrink-0" aria-hidden />
                        {o.patient?.user?.name || t('pro3.pharm.patient')} • {t('pro3.pharm.itemCount', { n: itemsCount })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      <ChevronRight className="h-5 w-5 shrink-0 text-sw-olive rtl:-scale-x-100" aria-hidden />
                    </div>
                  </div>

                  <div className="line-clamp-2 text-base text-sw-muted">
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

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-sw-hairline pt-3">
                    <span className="text-xl font-extrabold tabular-nums tracking-[-0.02em] text-sw-forest"><Currency amount={o.totalAmount} /></span>
                    {!isNew && (
                      <Button variant="outline" size="sm" className="font-bold" onClick={(e) => { e.stopPropagation(); setView('ph-order-detail', { id: o.id }) }} aria-label={`${t('common.viewDetails')} ${o.orderCode}`}>
                        {t('common.viewDetails')}
                      </Button>
                    )}
                    {isNew && (
                      <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="outline"
                          className="font-bold text-destructive hover:bg-destructive/10"
                          onClick={(e) => { e.stopPropagation(); setRejectConfirm(o) }}
                          disabled={acting === o.id}
                          aria-label={t('pro3.pharm.rejectOrderAria', { code: o.orderCode })}
                        >
                          {acting === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                          {t('phdash.rejectOrder')}
                        </Button>
                        <Button
                          arrowChip
                          className="flex-1 justify-between font-extrabold sm:flex-none"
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
      )}

      {/* Today so far — sales hero, sparkline from real order rows */}
      {(() => {
        const todayOrders = orders.filter((o) => new Date(o.createdAt).toDateString() === new Date().toDateString())
        const live = orders.filter((o) => !['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status))
        const sales7 = dailyBuckets(live, 7, (o) => o.totalAmount || 0)
        const todaySales = todayOrders
          .filter((o) => !['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status))
          .reduce((sum, o) => sum + (o.totalAmount || 0), 0)
        return (
          <StatHero
            tone="mint"
            icon={<ShoppingBag className="h-5 w-5" aria-hidden />}
            label={t('pharmv2.todaySoFar')}
            value={formatINR(todaySales)}
            sub={`${t(todayOrders.length === 1 ? 'pro3.pharm.orderCountOne' : 'pro3.pharm.orderCount', { n: todayOrders.length })}${sales7.some((v) => v > 0) ? ` · ${t('pharmv6.dash.last7Days')}` : ''}`}
            spark={sales7.some((v) => v > 0) ? sales7 : undefined}
            action={
              <Button variant="outline" size="sm" className="font-bold" onClick={() => setView('ph-earnings')}>
                {t('phdash.earnings')}
              </Button>
            }
          />
        )
      })()}

      {/* Reject confirmation */}
      <AlertDialog open={!!rejectConfirm} onOpenChange={(o) => !o && setRejectConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('pro3.pharm.rejectOrderTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('pro3.pharm.rejectOrderBody', { code: rejectConfirm?.orderCode ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base font-bold">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="min-h-12 rounded-full bg-destructive px-5 text-base font-bold text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (rejectConfirm) changeStatus(rejectConfirm, 'REJECTED')
                setRejectConfirm(null)
              }}
            >
              <XCircle className="h-4 w-4" />
              {t('pro3.pharm.rejectOrder')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="text-sm text-sw-muted flex items-center gap-1 pt-1">
        <Package className="h-4 w-4" aria-hidden /> {t('pro3.pharm.ordersLiveNote')}
      </p>
    </div>
  )
}
