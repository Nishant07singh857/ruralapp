'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Users, RefreshCw, Search, ShoppingBag,
} from 'lucide-react'
import { ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import {
  AgePill, EmptyArt, PanelHead, RichRow, Segmented, SkeletonRows, StatHero, fmtDate,
  dailyBuckets, initials, rise,
} from './ui'
import { ArrowButton } from '@/components/design/arrow-button'
import { friendlyError } from '@/lib/friendly-error'

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
}

interface Order {
  id: string
  orderCode: string
  status: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  patientId?: string | null
  patient?: { id?: string; user?: { name: string; phone?: string | null } } | null
}

interface Customer {
  id: string
  name: string
  phoneLast4: string
  orderCount: number
  cancelledCount: number
  totalSpent: number
  lastOrderAt: string
}


export function PhCustomers() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState<'spent' | 'orders' | 'recent'>('spent')
  const [visible, setVisible] = React.useState(24)
  React.useEffect(() => { setVisible(24) }, [search, sort])

  const load = React.useCallback(async () => {
    if (!pharmacyId) return
    if (orders.length === 0) setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[] }>('/orders')
      setOrders(data.items || [])
    } catch (e: any) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [pharmacyId, orders.length])

  React.useEffect(() => { load() }, [load])

  // Aggregate by patient ID (two customers can share a name).
  // Cancelled/rejected orders do not inflate order count or repeat status.
  const customers: Customer[] = React.useMemo(() => {
    const map = new Map<string, Customer>()
    for (const o of orders) {
      const pid = o.patient?.id || o.patientId
      if (!pid) continue
      const name = o.patient?.user?.name || t('pro3.pharm.unknown')
      const phone = o.patient?.user?.phone || ''
      const dead = ['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status)
      const existing = map.get(pid)
      if (existing) {
        if (dead) existing.cancelledCount += 1
        else { existing.orderCount += 1; existing.totalSpent += o.totalAmount || 0 }
        if (new Date(o.createdAt) > new Date(existing.lastOrderAt)) existing.lastOrderAt = o.createdAt
      } else {
        map.set(pid, {
          id: pid, name,
          phoneLast4: phone.replace(/\D/g, '').slice(-4),
          orderCount: dead ? 0 : 1,
          cancelledCount: dead ? 1 : 0,
          totalSpent: dead ? 0 : (o.totalAmount || 0),
          lastOrderAt: o.createdAt,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent)
  }, [orders, t])

  const filtered = customers
    .filter((c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) =>
      sort === 'orders' ? b.orderCount - a.orderCount
      : sort === 'recent' ? (a.lastOrderAt < b.lastOrderAt ? 1 : -1)
      : b.totalSpent - a.totalSpent)

  if (!pharmacyId) {
    return <EmptyArt kind="customers" title={t('pro3.pharm.noPharmacyLinked')} sub={t('pro3.pharm.contactAdmin')} />
  }

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.customersEyebrow')}
        title={t('phdash.customers')}
        accent={t('pro3.pharm.customersAccent')}
        sub={t('pro3.pharm.customersHint')}
        actions={
          <>
            <Button className="rounded-full" variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined}>
              <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
            <ArrowButton onClick={() => setView('ph-assisted')}>
              <Users className="h-5 w-5" aria-hidden /> {t('pro3.pharm.assistedOrder')}
            </ArrowButton>
          </>
        }
      />

      <div className="ph-toolbar"><div className="ph-toolbar-search relative">
        <Search className="absolute start-5 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden="true" />
        <Input
          placeholder={t('pro3.pharm.searchCustomer')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          type="search"
          enterKeyHint="search"
          className="min-h-14 rounded-full bg-sw-card ps-12 pe-5 text-base"
          aria-label={t('pro3.pharm.searchCustomer')}
        />
      </div></div>

      {loading ? (
        <SkeletonRows label={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind="customers"
          title={search ? t('pro3.pharm.noMatchingCustomers') : t('pro3.pharm.noCustomersYet')}
          sub={search ? t('pro3.pharm.tryDifferentSearch') : t('pro3.pharm.noCustomersHint')}
          action={search ? <Button className="rounded-full" variant="outline" onClick={() => setSearch('')}>{t('pharmv2.clearSearch')}</Button> : undefined}
        />
      ) : (
        <>
          {(() => {
            const totalRevenue = customers.reduce((sum, c) => sum + c.totalSpent, 0)
            const totalOrders = customers.reduce((sum, c) => sum + c.orderCount, 0)
            const live = orders.filter((o) => !['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status))
            const sales7 = dailyBuckets(live, 7, (o) => o.totalAmount || 0)
            const repeat = customers.filter((c) => c.orderCount > 1).length
            return (
              <>
                <div className="grid gap-3 lg:grid-cols-3">
                  <div {...rise(0)} className="lg:col-span-2">
                    <StatHero
                      tone="forest"
                      icon={<Users className="h-5 w-5" aria-hidden />}
                      label={t('pro3.pharm.totalRevenue')}
                      value={formatINR(totalRevenue)}
                      sub={`${t('pro3.pharm.totalCustomers')}: ${customers.length} · ${t('pro3.pharm.totalOrders')}: ${totalOrders}${sales7.some((v) => v > 0) ? ` · ${t('pharmv6.dash.last7Days')}` : ''}`}
                      spark={sales7.some((v) => v > 0) ? sales7 : undefined}
                      delta={repeat > 0 ? t('pharmv6.customers.repeatCount', { n: repeat }) : undefined}
                    />
                  </div>
                  <div {...rise(1)}>
                    <StatHero
                      tone="mint"
                      icon={<ShoppingBag className="h-5 w-5" aria-hidden />}
                      label={t('pro3.pharm.avgOrderValue')}
                      value={formatINR(totalRevenue / Math.max(1, totalOrders))}
                      sub={t('pharmv6.customers.avgHint')}
                    />
                  </div>
                </div>
                <Segmented
                  className="ph-tabs mt-3"
                  value={sort}
                  onChange={(v) => setSort(v as typeof sort)}
                  options={[
                    { value: 'spent', label: t('pharmv6.customers.sortSpent') },
                    { value: 'orders', label: t('pharmv6.customers.sortOrders') },
                    { value: 'recent', label: t('pharmv6.customers.sortRecent') },
                  ]}
                />
                <div className="ph-listhead" aria-live="polite">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-forest" />
          <span className="ph-listhead-title text-sw-forest">{t('phdash.customers')}</span>
          <span className="ph-listhead-count bg-sw-mint text-sw-forest">{filtered.length}</span>
          {orders.length >= 100 && <span className="text-sm font-semibold text-sw-muted">{t('pharmv7.list.cappedLatest', { n: orders.length })}</span>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                  {filtered.slice(0, visible).map((c, i) => (
                    <div key={c.id} {...rise(i)} className="space-y-2">
                      <RichRow
                        avatarText={initials(c.name)}
                        title={c.phoneLast4 ? `${c.name} · ••••${c.phoneLast4}` : c.name}
                        sub={`${t(c.orderCount === 1 ? 'pro3.pharm.orderCountOne' : 'pro3.pharm.orderCount', { n: c.orderCount })} · ${t('pro3.pharm.lastOrder')} ${fmtDate(c.lastOrderAt)}`}
                        meta={<AgePill t={t} iso={c.lastOrderAt} open={false} />}
                        status={c.orderCount > 1 ? t('pharmv6.customers.repeat') : undefined}
                        statusTone="olive"
                        right={<span className="ph-amount text-sw-forest">{formatINR(c.totalSpent)}</span>}
                      />
                      <div
                        role="img"
                        aria-label={`${t('pro3.pharm.totalSpent')} ${formatINR(c.totalSpent)}`}
                        className="ph-thinbar overflow-hidden rounded-full bg-sw-mint"
                      >
                        <div
                          className="h-full rounded-full bg-sw-olive transition-[width] duration-250 ease-out motion-reduce:transition-none"
                          style={{ width: `${totalRevenue > 0 ? Math.max(3, (c.totalSpent / totalRevenue) * 100) : 0}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
        {visible < filtered.length && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <p className="text-sm font-semibold tabular-nums text-sw-muted">{t('pub.dir.showing', { shown: visible, total: filtered.length })}</p>
            <Button variant="outline" className="rounded-full min-h-12 px-6 font-bold" onClick={() => setVisible((v) => v + 24)}>{t('pub.dir.loadMore')}</Button>
          </div>
        )}
              </>
            )
          })()}
        </>
      )}
    </div>
  )
}
