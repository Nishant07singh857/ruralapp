'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { useOrders } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag,
  Store,
  Truck,
  Clock,
  ChevronRight,
  CreditCard,
  RefreshCw,
  Package,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, FocalBand, FocalStat, ScreenHead, Segmented, fmtDate, statusLabel, SortSelect, tOr, ShowMore, useVisibleCount, safeNumber } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { shouldShowOrderEta } from '@/lib/order-eta'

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
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)
  const ordersQuery = useOrders<{ items: Order[] }>()
  const orders = ordersQuery.data?.items || []
  const loading = ordersQuery.isLoading
  const error = ordersQuery.error ? friendlyError(ordersQuery.error) : null
  const { refetch } = ordersQuery
  const load = React.useCallback(() => { refetch() }, [refetch])


  // Live update for active orders via custom event
  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  const filtered = orders.filter((o) => {
    if (filter === 'active' && !ACTIVE_STATUSES.includes(o.status)) return false
    if (filter === 'completed' && !COMPLETED_STATUSES.includes(o.status)) return false
    const q = search.trim().toLowerCase()
    if (!q) return true
    return [o.orderCode, o.pharmacy?.name, ...(o.items || []).map((i) => i.medicineName)]
      .filter(Boolean).join(' ').toLowerCase().includes(q)
  }).sort((a, b) => sort === 'oldest'
    ? String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    : sort === 'amount'
      ? safeNumber(b.totalAmount) - safeNumber(a.totalAmount)
      : String(b.createdAt || '').localeCompare(String(a.createdAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <ScreenHead
        eyebrow={t('pat2.orders.eyebrow')}
        title={t('pat2.orders.title')}
        accent={t('pat2.orders.accent')}
        sub={t('pat.ordersSub')}
        action={
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} className="min-h-12 rounded-full px-4">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        }
      />

      {orders.some((o) => ACTIVE_STATUSES.includes(o.status)) ? (
        <FocalBand eyebrow={t('pat6.orders.liveNow')} delay={60}>
          <div className="mt-1 grid grid-cols-2 gap-3 sm:max-w-lg">
            <FocalStat
              icon={<Truck className="h-4 w-4" aria-hidden />}
              label={t('pat.active')}
              value={t('pat6.home.activeOrdersCount', { count: orders.filter((o) => ACTIVE_STATUSES.includes(o.status)).length })}
            />
            <FocalStat
              icon={<ShoppingBag className="h-4 w-4" aria-hidden />}
              label={t('pat2.orders.all')}
              value={orders.length}
            />
          </div>
        </FocalBand>
      ) : null}

      <label className="flex min-h-14 max-w-xl items-center gap-3 rounded-2xl border border-input bg-sw-card px-5 focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40">
        <span className="sr-only">{t('common.search')}</span>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('common.search')}
          className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
          options={[
            { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
            { value: 'oldest', label: tOr(t, 'pat2.common.sortOldest', 'Oldest first') },
            { value: 'amount', label: tOr(t, 'pat2.orders.sortAmount', 'Highest amount') },
          ]} />
      </div>
      <Segmented
        options={[
          { value: 'all', label: t('pat2.orders.all'), badge: orders.length || undefined },
          { value: 'active', label: t('pat.active'), badge: orders.filter((o) => ACTIVE_STATUSES.includes(o.status)).length || undefined },
          { value: 'completed', label: t('pat.completed'), badge: orders.filter((o) => COMPLETED_STATUSES.includes(o.status)).length || undefined },
        ]}
        value={filter}
        onChange={(v) => setFilter(v as typeof filter)}
      />

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={4} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        orders.length > 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : (
          <EmptyArt
            kind="box"
            title={t('order.empty')}
            sub={t('pat2.orders.emptyMsg')}
            action={<ArrowButton onClick={() => setView('find-medicine')}>{t('home.findMedicine')}</ArrowButton>}
          />
        )
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.slice(0, visible.count).map((o) => (
            <Card
              key={o.id}
              className={`p-card p-rise relative transition-[color,background-color,border-color,transform] hover:bg-sw-sage ${['REJECTED', 'FAILED'].includes(o.status) || o.gateStatus === 'REJECTED' ? 'border-destructive/50' : ''} motion-safe:active:scale-[0.99]`}
            >
              <CardContent className="space-y-3 p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-card bg-sw-mint text-sw-forest"><Package className="h-8 w-8" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-lg font-semibold text-sw-ink"><button type="button" onClick={() => setView('order-detail', { id: o.id })} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{o.orderCode}</button></div>
                    <div className="mt-1 flex items-center gap-1.5 text-sm text-sw-muted">
                      <Store className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="break-words">{o.pharmacy?.name || t('med.pharmacy')}</span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={o.status} label={statusLabel(t, 'order.status', o.status)} />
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
                    {fmtDate(o.createdAt)}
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
                      {statusLabel(t, 'order.payment', o.payment.status)}
                    </span>
                  )}
                  {shouldShowOrderEta(o.status, o.delivery?.etaMinutes) && o.fulfilmentType === 'DELIVERY' && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-3 py-1 font-semibold text-sw-forest">
                      <Truck className="h-4 w-4" aria-hidden /> {t('pat2.orders.eta', { mins: o.delivery!.etaMinutes! })}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between border-t border-sw-hairline pt-3">
                  <span className="text-sm text-sw-muted">
                    {t.plural('pat2.orders.itemsCount', (o.items || []).length)}
                  </span>
                  <span className="text-xl font-semibold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {!loading && !error ? (
        <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />
      ) : null}
    </div>
  )
}
