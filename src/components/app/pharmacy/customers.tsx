'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Users, RefreshCw, Search, ShoppingBag, Calendar, User,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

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
  patient?: { user?: { name: string } } | null
}

interface Customer {
  name: string
  orderCount: number
  totalSpent: number
  lastOrderAt: string
}

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase()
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

  const load = React.useCallback(async () => {
    if (!pharmacyId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[] }>('/orders')
      setOrders(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [pharmacyId])

  React.useEffect(() => { load() }, [load])

  // Aggregate by patient name (read-only)
  const customers: Customer[] = React.useMemo(() => {
    const map = new Map<string, Customer>()
    for (const o of orders) {
      const name = o.patient?.user?.name || t('pro3.pharm.unknown')
      const existing = map.get(name)
      const spent = o.status !== 'CANCELLED' && o.status !== 'REJECTED' && o.status !== 'FAILED' ? (o.totalAmount || 0) : 0
      if (existing) {
        existing.orderCount += 1
        existing.totalSpent += spent
        if (new Date(o.createdAt) > new Date(existing.lastOrderAt)) {
          existing.lastOrderAt = o.createdAt
        }
      } else {
        map.set(name, {
          name,
          orderCount: 1,
          totalSpent: spent,
          lastOrderAt: o.createdAt,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent)
  }, [orders, t])

  const filtered = customers.filter((c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()))

  if (!pharmacyId) {
    return <EmptyState icon={Users} title={t('pro3.pharm.noPharmacyLinked')} message={t('pro3.pharm.contactAdmin')} />
  }

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <Eyebrow>{t('pro3.pharm.customersEyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('phdash.customers')} <span className="text-sw-olive">{t('pro3.pharm.customersAccent')}</span>
          </h1>
          <p className="mt-2 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pro3.pharm.customersHint')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton onClick={() => setView('ph-assisted')}>
            <Users className="h-5 w-5" aria-hidden /> {t('pro3.pharm.assistedOrder')}
          </ArrowButton>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute start-5 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden="true" />
        <Input
          placeholder={t('pro3.pharm.searchCustomer')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-14 rounded-full bg-sw-card ps-12 text-base"
          aria-label={t('pro3.pharm.searchCustomer')}
        />
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search ? t('pro3.pharm.noMatchingCustomers') : t('pro3.pharm.noCustomersYet')}
          message={search ? t('pro3.pharm.tryDifferentSearch') : t('pro3.pharm.noCustomersHint')}
          actionLabel={search ? t('pharmv2.clearSearch') : undefined}
          onAction={search ? () => setSearch('') : undefined}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none">
              <CardContent className="h-full bg-sw-sage p-5 text-sw-forest">
                <div className="text-base font-medium">{t('pro3.pharm.totalCustomers')}</div>
                <div className="break-words text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl">{customers.length}</div>
              </CardContent>
            </Card>
            <Card className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none">
              <CardContent className="h-full bg-sw-mint p-5 text-sw-forest">
                <div className="text-base font-medium">{t('pro3.pharm.totalRevenue')}</div>
                <div className="break-words text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl"><Currency amount={customers.reduce((s, c) => s + c.totalSpent, 0)} /></div>
              </CardContent>
            </Card>
            <Card className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none">
              <CardContent className="h-full bg-sw-mint p-5 text-sw-forest">
                <div className="text-base font-medium">{t('pro3.pharm.totalOrders')}</div>
                <div className="break-words text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl">{customers.reduce((s, c) => s + c.orderCount, 0)}</div>
              </CardContent>
            </Card>
            <Card className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none">
              <CardContent className="h-full bg-sw-lime p-5 text-sw-forest">
                <div className="text-base font-medium">{t('pro3.pharm.avgOrderValue')}</div>
                <div className="break-words text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl">
                  <Currency amount={customers.reduce((s, c) => s + c.totalSpent, 0) / Math.max(1, customers.reduce((s, c) => s + c.orderCount, 0))} />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((c, i) => (
              <Card key={i} className="rounded-[1.75rem] border-sw-hairline bg-sw-card shadow-none">
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <Avatar className="size-14 shrink-0 bg-sw-forest text-sw-lime">
                      <AvatarFallback className="bg-transparent text-lg font-semibold text-sw-lime">{initials(c.name) || '?'}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 truncate text-lg font-semibold text-sw-forest">
                        <User className="h-4 w-4 text-sw-muted" />
                        {c.name}
                      </div>
                      <div className="text-[13px] text-sw-muted">{t('pro3.pharm.orderCount', { n: c.orderCount })}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-base pt-1.5 border-t border-sw-hairline">
                    <span className="text-sw-muted inline-flex items-center gap-1 text-[13px]">
                      <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden />
                      {t('pro3.pharm.totalSpent')}
                    </span>
                    <span className="text-2xl font-medium tabular-nums tracking-tight text-sw-forest"><Currency amount={c.totalSpent} /></span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-sw-muted">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-4 w-4" aria-hidden /> {t('pro3.pharm.lastOrder')}
                    </span>
                    <span>{new Date(c.lastOrderAt).toLocaleDateString()}</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
