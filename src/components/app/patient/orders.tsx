'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ShoppingBag, Store, Truck, Clock, ChevronRight, CreditCard, MapPin, RefreshCw, Package,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, OrderCardSkeleton,
} from '@/components/app/common/states'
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
  transactionId: string | null
}

interface Delivery {
  id: string
  status: string
  partnerName: string | null
  etaMinutes: number | null
  otp: string | null
}

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  pharmacy: { id: string; name: string; address: string }
  payment: Payment | null
  delivery: Delivery | null
  gateStatus?: string | null
}

const ACTIVE_STATUSES = ['REQUESTED', 'PHARMACY_RESPONDED', 'PRESCRIPTION_VERIFICATION', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY']
const COMPLETED_STATUSES = ['DELIVERED', 'CANCELLED', 'REJECTED', 'FAILED']

export function OrdersView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [filter, setFilter] = React.useState<'all' | 'active' | 'completed'>('all')
  const ordersQuery = useOrders<{ items: Order[] }>()
  const orders = ordersQuery.data?.items || []
  const loading = ordersQuery.isLoading
  const error = ordersQuery.error ? (ordersQuery.error as Error).message : null
  const { refetch } = ordersQuery
  const load = React.useCallback(() => { refetch() }, [refetch])

  React.useEffect(() => { if (error) toast.error(error) }, [error])

  // Live update for active orders via custom event
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const filtered = orders.filter((o) => {
    if (filter === 'active') return ACTIVE_STATUSES.includes(o.status)
    if (filter === 'completed') return COMPLETED_STATUSES.includes(o.status)
    return true
  })

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-primary" />
            {t('nav.orders')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('pat.ordersSub')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList>
          <TabsTrigger value="all">All</TabsTrigger>
          <TabsTrigger value="active">{t('pat.active')}</TabsTrigger>
          <TabsTrigger value="completed">{t('pat.completed')}</TabsTrigger>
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
          title={t('order.empty')}
          message="Search for medicines or upload a prescription to get started."
          actionLabel={t('home.findMedicine')}
          onAction={() => setView('find-medicine')}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((o) => (
            <Card
              key={o.id}
              role="button"
              tabIndex={0}
              onClick={() => setView('order-detail', { id: o.id })}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('order-detail', { id: o.id })}
              className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{o.orderCode}</div>
                    <div className="text-xs text-muted-foreground flex items-center gap-1">
                      <Store className="h-3 w-3" />
                      {o.pharmacy?.name || t('med.pharmacy')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </div>

                <div className="text-xs text-muted-foreground line-clamp-2">
                  {(o.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-0.5">
                    <Clock className="h-3 w-3" />
                    {new Date(o.createdAt).toLocaleDateString()}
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
                  {o.delivery?.etaMinutes && o.fulfilmentType === 'DELIVERY' && (
                    <span className="inline-flex items-center gap-0.5">
                      <Truck className="h-3 w-3" /> ETA {o.delivery.etaMinutes} min
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-border/40">
                  <span className="text-xs text-muted-foreground">
                    {(o.items || []).length} item{(o.items || []).length > 1 ? 's' : ''}
                  </span>
                  <span className="font-semibold"><Currency amount={o.totalAmount} /></span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
