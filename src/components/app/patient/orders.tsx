'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  ShoppingBag, Store, Truck, Clock, ChevronRight, CreditCard, RefreshCw, Package,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  EmptyState as DesignEmptyState, ErrorState as DesignErrorState, LoadingState as DesignLoadingState,
} from '@/components/design/states'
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
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow>{t('pat2.orders.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-3xl font-medium leading-[1.2] tracking-tight text-sw-forest sm:text-4xl">{t('pat2.orders.title')} <span className="text-sw-olive">{t('pat2.orders.accent')}</span></h1>
          <p className="mt-2 text-base text-sw-muted">{t('pat.ordersSub')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList className="w-full border-sw-hairline bg-sw-sage sm:w-fit">
          <TabsTrigger value="all" className="min-h-12 min-w-0 flex-1 px-2 text-base data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream sm:px-5">{t('pat2.orders.all')}</TabsTrigger>
          <TabsTrigger value="active" className="min-h-12 min-w-0 flex-1 px-2 text-base data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream sm:px-5">{t('pat.active')}</TabsTrigger>
          <TabsTrigger value="completed" className="min-h-12 min-w-0 flex-1 px-2 text-base data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream sm:px-5">{t('pat.completed')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={4} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <DesignEmptyState
          icon={<ShoppingBag />}
          title={t('order.empty')}
          description={t('pat2.orders.emptyMsg')}
          action={<ArrowButton onClick={() => setView('find-medicine')}>{t('home.findMedicine')}</ArrowButton>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((o) => (
            <Card
              key={o.id}
              role="button"
              tabIndex={0}
              onClick={() => setView('order-detail', { id: o.id })}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('order-detail', { id: o.id })}
              className={`cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 transition-[color,background-color,border-color,transform] hover:bg-sw-sage ${['REJECTED', 'FAILED'].includes(o.status) || o.gateStatus === 'REJECTED' ? 'border-destructive/50' : ''} motion-safe:active:scale-[0.99]`}
            >
              <CardContent className="space-y-3 p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-[20px] bg-[linear-gradient(150deg,var(--sw-mint),var(--sw-sage))] text-sw-forest"><Package className="h-8 w-8" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-lg font-semibold text-sw-ink">{o.orderCode}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-sm text-sw-muted">
                      <Store className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="truncate">{o.pharmacy?.name || t('med.pharmacy')}</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      {o.gateStatus && o.gateStatus !== 'NOT_REQUIRED' && (
                        <StatusBadge status={o.gateStatus} label={t(`gate.${o.gateStatus}`)} />
                      )}
                    </div>
                  </div>
                  <ChevronRight className="mt-2 h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                </div>

                <div className="line-clamp-2 text-base text-sw-muted">
                  {(o.items || []).map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-sw-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-4 w-4" aria-hidden />
                    {new Date(o.createdAt).toLocaleDateString()}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    {o.fulfilmentType === 'DELIVERY' ? (
                      <><Truck className="h-4 w-4" aria-hidden /> {t('order.fulfilment.DELIVERY')}</>
                    ) : (
                      <><Store className="h-4 w-4" aria-hidden /> {t('order.fulfilment.PICKUP')}</>
                    )}
                  </span>
                  {o.payment && (
                    <span className="inline-flex items-center gap-1.5">
                      <CreditCard className="h-4 w-4" aria-hidden />
                      {t(`order.payment.${o.payment.status}`) || o.payment.status}
                    </span>
                  )}
                  {o.delivery?.etaMinutes && o.fulfilmentType === 'DELIVERY' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-3 py-1 font-semibold text-sw-forest">
                      <Truck className="h-4 w-4" aria-hidden /> {t('pat2.orders.eta', { mins: o.delivery.etaMinutes })}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-sw-hairline pt-3">
                  <span className="text-sm text-sw-muted">
                    {t('pat2.orders.itemsCount', { count: (o.items || []).length })}
                  </span>
                  <span className="text-xl font-semibold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
