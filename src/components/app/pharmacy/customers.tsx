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
      const name = o.patient?.user?.name || 'Unknown'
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
  }, [orders])

  const filtered = customers.filter((c) => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()))

  if (!pharmacyId) {
    return <EmptyState icon={Users} title="No pharmacy linked" message="Contact an admin." />
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            {t('phdash.customers')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Read-only summary of patients who&apos;ve ordered from your pharmacy.
          </p>
        </div>
        <Button className="min-h-12 text-base" onClick={() => setView('ph-assisted')}>
          <Users className="h-5 w-5" /> Patient ki madad se order
        </Button>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input
          placeholder="Search customer by name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          aria-label="Search customers"
        />
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title={search ? 'No matching customers' : 'No customers yet'}
          message={search ? 'Try a different search.' : 'Once patients place orders with your pharmacy, they will appear here.'}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card>
              <CardContent className="p-4 bg-muted/30 rounded-lg">
                <div className="text-xs text-muted-foreground">Total customers</div>
                <div className="text-2xl font-semibold tabular-nums">{customers.length}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-secondary text-success rounded-lg">
                <div className="text-xs opacity-80">Total revenue</div>
                <div className="text-2xl font-semibold tabular-nums"><Currency amount={customers.reduce((s, c) => s + c.totalSpent, 0)} /></div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-secondary text-success rounded-lg">
                <div className="text-xs opacity-80">Total orders</div>
                <div className="text-2xl font-semibold tabular-nums">{customers.reduce((s, c) => s + c.orderCount, 0)}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 bg-secondary text-warning rounded-lg">
                <div className="text-xs opacity-80">Avg order value</div>
                <div className="text-2xl font-semibold tabular-nums">
                  <Currency amount={customers.reduce((s, c) => s + c.totalSpent, 0) / Math.max(1, customers.reduce((s, c) => s + c.orderCount, 0))} />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((c, i) => (
              <Card key={i}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <Avatar className="h-10 w-10 bg-primary/10 text-primary">
                      <AvatarFallback>{initials(c.name) || '?'}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        {c.name}
                      </div>
                      <div className="text-xs text-muted-foreground">{c.orderCount} order{c.orderCount !== 1 ? 's' : ''}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-sm pt-1.5 border-t border-border/40">
                    <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                      <ShoppingBag className="h-3 w-3" />
                      Total spent
                    </span>
                    <span className="font-semibold"><Currency amount={c.totalSpent} /></span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> Last order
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
