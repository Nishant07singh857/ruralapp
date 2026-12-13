'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { usePharmacyOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ShoppingBag, Truck, Store, Clock, ChevronRight, CreditCard, RefreshCw,
  CheckCircle2, XCircle, Loader2, User, Package,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, OrderCardSkeleton,
} from '@/components/app/common/states'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { toast } from 'sonner'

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
  const error = ordersQuery.error ? (ordersQuery.error as Error).message : null
  const [filter, setFilter] = React.useState<Filter>('all')
  const [acting, setActing] = React.useState<string | null>(null)
  const [rejectConfirm, setRejectConfirm] = React.useState<Order | null>(null)

  const load = React.useCallback(() => { void ordersQuery.refetch() }, [ordersQuery])

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const changeStatus = async (order: Order, nextStatus: string, markPaid = false) => {
    setActing(order.id)
    try {
      await api.post(`/orders/${order.id}/status`, { status: nextStatus, markPaid })
      toast.success(`Order ${nextStatus === 'CONFIRMED' ? 'accepted' : nextStatus.toLowerCase().replace(/_/g, ' ')}`)
      load()
    } catch (e: any) {
      toast.error(e.message)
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
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-primary" />
            Orders
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Orders placed by patients at your pharmacy. Accept, fulfil, and track in real time.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {gateQueue.length > 0 && (
        <div className="rounded-lg border border-border bg-secondary text-warning p-3 space-y-2" role="alert">
          <div className="font-medium text-sm">{t('gate.queueTitle')} ({gateQueue.length})</div>
          <div className="flex flex-wrap gap-2">
            {gateQueue.map((o) => (
              <Button
                key={o.id}
                variant="outline"
                className="min-h-11 bg-white"
                onClick={() => setView('ph-order-detail', { id: o.id })}
              >
                {o.orderCode} • {t('gate.PENDING')}
              </Button>
            ))}
          </div>
        </div>
      )}

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="new">New</TabsTrigger>
          <TabsTrigger value="inprogress">In-progress</TabsTrigger>
          <TabsTrigger value="completed">Completed</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <OrderCardSkeleton key={i} />)}
        </div>
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No orders"
          message="When patients place orders with your pharmacy they will appear here live."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => {
            const itemsCount = (o.items || []).length
            const isNew = o.status === 'REQUESTED'
            return (
              <Card
                key={o.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('ph-order-detail', { id: o.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-order-detail', { id: o.id })}
                className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        {o.orderCode}
                        {isNew && (
                          <span className="rounded-full bg-secondary text-warning text-[13px] font-medium px-1.5 py-0.5 border border-border">
                            New
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                        <User className="h-3 w-3" />
                        {o.patient?.user?.name || 'Patient'} • {itemsCount} item{itemsCount !== 1 ? 's' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  <div className="text-xs text-muted-foreground line-clamp-2">
                    {(o.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" /> {new Date(o.createdAt).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      {o.fulfilmentType === 'DELIVERY' ? (
                        <><Truck className="h-3 w-3" /> {t('order.fulfilment.DELIVERY')}</>
                      ) : (
                        <><Store className="h-3 w-3" /> {t('order.fulfilment.PICKUP')}</>
                      )}
                    </span>
                    {o.payment && (
                      <span className="inline-flex items-center gap-0.5">
                        <CreditCard className="h-3 w-3" />
                        {t(`order.payment.${o.payment.status}`) || o.payment.status}
                      </span>
                    )}
                    {o.gateStatus && o.gateStatus !== 'NOT_REQUIRED' && (
                      <StatusBadge status={o.gateStatus} label={t(`gate.${o.gateStatus}`)} />
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-border/40 gap-2">
                    <span className="font-semibold"><Currency amount={o.totalAmount} /></span>
                    {isNew && (
                      <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={(e) => { e.stopPropagation(); setRejectConfirm(o) }}
                          disabled={acting === o.id}
                          aria-label={`Reject ${o.orderCode}`}
                        >
                          {acting === o.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                          {t('phdash.rejectOrder')}
                        </Button>
                        <Button
                          size="sm"
                          onClick={(e) => { e.stopPropagation(); changeStatus(o, 'CONFIRMED', true) }}
                          disabled={acting === o.id}
                          aria-label={`Accept ${o.orderCode}`}
                        >
                          {acting === o.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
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

      {/* Reject confirmation */}
      <AlertDialog open={!!rejectConfirm} onOpenChange={(o) => !o && setRejectConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this order?</AlertDialogTitle>
            <AlertDialogDescription>
              {rejectConfirm?.orderCode} — This will cancel the order and refund the patient. The action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (rejectConfirm) changeStatus(rejectConfirm, 'REJECTED')
                setRejectConfirm(null)
              }}
            >
              <XCircle className="h-4 w-4" />
              Reject order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <p className="text-[13px] text-muted-foreground flex items-center gap-1 pt-1">
        <Package className="h-3 w-3" /> Order list refreshes live when patients act or you change a status.
      </p>
    </div>
  )
}
