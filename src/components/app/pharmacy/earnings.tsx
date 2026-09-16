'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts'
import {
  Coins, RefreshCw, TrendingUp, TrendingDown, Wallet, CreditCard, ShoppingBag,
  Receipt, Calendar,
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

interface Payment {
  id: string
  method: string
  status: string
  amount: number
}

interface Order {
  id: string
  orderCode: string
  status: string
  totalAmount: number
  createdAt: string
  items: OrderItem[]
  payment: Payment | null
}

const RECHARTS_PRIMARY = '#0d9488' // teal-600 (avoid indigo/blue)

function startOfDay(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function isThisWeek(d: Date) {
  const now = new Date()
  const weekAgo = new Date(now)
  weekAgo.setDate(now.getDate() - 7)
  return d >= weekAgo
}

function isThisMonth(d: Date) {
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
}

function isToday(d: Date) {
  return isSameDay(d, new Date())
}

export function PhEarnings() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const pharmacyId = session?.pharmacyId

  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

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

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:order-status', handler)
    return () => window.removeEventListener('swasth:order-status', handler)
  }, [load])

  // Compute earnings
  const validOrders = orders.filter(
    (o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED' && o.status !== 'FAILED'
  )

  const todaysEarnings = validOrders.filter((o) => isToday(new Date(o.createdAt))).reduce((s, o) => s + o.totalAmount, 0)
  const weekEarnings = validOrders.filter((o) => isThisWeek(new Date(o.createdAt))).reduce((s, o) => s + o.totalAmount, 0)
  const monthEarnings = validOrders.filter((o) => isThisMonth(new Date(o.createdAt))).reduce((s, o) => s + o.totalAmount, 0)
  const totalEarnings = validOrders.reduce((s, o) => s + o.totalAmount, 0)
  const totalOrders = orders.length
  const avgOrder = totalOrders > 0 ? totalEarnings / validOrders.length : 0
  const successfulPayments = orders.filter((o) => o.payment?.status === 'SUCCESS').length
  const pendingPayments = orders.filter((o) => o.payment?.status === 'PENDING').length

  // Daily earnings for last 7 days
  const chartData = React.useMemo(() => {
    const today = startOfDay(new Date())
    const days: { date: Date; label: string; earnings: number; orders: number }[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const dayOrders = validOrders.filter((o) => isSameDay(new Date(o.createdAt), d))
      days.push({
        date: d,
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        earnings: dayOrders.reduce((s, o) => s + o.totalAmount, 0),
        orders: dayOrders.length,
      })
    }
    return days
  }, [validOrders])

  const summary = [
    { label: 'Today', value: todaysEarnings, icon: Coins, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'This week', value: weekEarnings, icon: TrendingUp, tone: 'bg-teal-50 text-teal-700' },
    { label: 'This month', value: monthEarnings, icon: Calendar, tone: 'bg-amber-50 text-amber-700' },
    { label: 'Total', value: totalEarnings, icon: Wallet, tone: 'bg-muted text-foreground' },
  ]

  const stats = [
    { label: 'Total orders', value: totalOrders, icon: ShoppingBag, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Avg order value', value: avgOrder, icon: Receipt, tone: 'bg-teal-50 text-teal-700' },
    { label: 'Successful payments', value: successfulPayments, icon: CreditCard, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Pending payments', value: pendingPayments, icon: TrendingDown, tone: 'bg-amber-50 text-amber-700' },
  ]

  if (!pharmacyId) {
    return <EmptyState icon={Coins} title="No pharmacy linked" message="Contact an admin." />
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Coins className="h-5 w-5 text-primary" />
            {t('phdash.earnings')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Track your pharmacy&apos;s revenue. Cancelled/rejected orders are excluded from earnings.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label="Refresh">
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={Coins}
          title="No earnings yet"
          message="Once patients place and pay for orders at your pharmacy, your earnings will appear here."
        />
      ) : (
        <>
          {/* Earnings summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {summary.map((s, i) => (
              <Card key={i}>
                <CardContent className={`p-4 ${s.tone} rounded-lg space-y-1`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs opacity-80">{s.label} earnings</span>
                    <s.icon className="h-4 w-4" />
                  </div>
                  <div className="text-xl md:text-2xl font-semibold tabular-nums">
                    <Currency amount={s.value} />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {stats.map((s, i) => (
              <Card key={i}>
                <CardContent className={`p-4 ${s.tone} rounded-lg space-y-1`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs opacity-80">{s.label}</span>
                    <s.icon className="h-4 w-4" />
                  </div>
                  <div className="text-xl font-semibold tabular-nums">
                    {typeof s.value === 'number' ? s.value : <Currency amount={s.value as number} />}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Chart */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-primary" />
                Daily earnings — last 7 days
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full" role="img" aria-label="Bar chart of daily earnings for the last 7 days">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.4} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={{ stroke: 'hsl(var(--border))' }}
                      tickFormatter={(v) => `₹${v}`}
                    />
                    <Tooltip
                      cursor={{ fill: 'hsl(var(--muted))', opacity: 0.3 }}
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        fontSize: 12,
                        color: 'hsl(var(--popover-foreground))',
                      }}
                      formatter={(value: any, name: any) => {
                        if (name === 'earnings') return [`₹${Number(value).toLocaleString('en-IN')}`, 'Earnings']
                        return [value, name]
                      }}
                    />
                    <Bar
                      dataKey="earnings"
                      fill={RECHARTS_PRIMARY}
                      radius={[4, 4, 0, 0]}
                      name="earnings"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Orders list */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Receipt className="h-4 w-4 text-primary" />
                Order-wise earnings
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {orders.map((o) => {
                  const excluded = ['CANCELLED', 'REJECTED', 'FAILED'].includes(o.status)
                  return (
                    <div
                      key={o.id}
                      className={`rounded-lg border border-border/60 p-3 ${excluded ? 'opacity-60 bg-muted/20' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm truncate">{o.orderCode}</div>
                          <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" /> {new Date(o.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`font-semibold ${excluded ? 'text-muted-foreground line-through' : ''}`}>
                            <Currency amount={o.totalAmount} />
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {o.payment?.status ? (t(`order.payment.${o.payment.status}`) || o.payment.status) : '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
