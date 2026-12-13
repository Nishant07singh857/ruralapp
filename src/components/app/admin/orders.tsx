'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  ShoppingBag, RefreshCw, Search, Calendar, Store, User, Truck, Package,
  CreditCard, MapPin, History, Clock,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface OrderItem {
  id: string
  medicineName: string
  quantity: number
  price: number
  mrp?: number | null
}

interface Payment {
  id: string
  amount: number
  method: string
  status: string
  transactionId?: string | null
}

interface Delivery {
  id: string
  partnerName?: string | null
  partnerPhone?: string | null
  status: string
  etaMinutes?: number | null
  otp?: string | null
}

interface StatusHistoryEntry {
  id: string
  status: string
  notes?: string | null
  createdAt: string
}

interface Order {
  id: string
  orderCode: string
  status: string
  fulfilmentType: string
  medicineTotal: number
  deliveryFee: number
  platformFee: number
  taxAmount: number
  discountAmount: number
  totalAmount: number
  deliveryAddress?: string | null
  deliveryPincode?: string | null
  notes?: string | null
  createdAt: string
  updatedAt: string
  items: OrderItem[]
  patient?: { id: string; user?: { name: string; email?: string; phone?: string | null } | null } | null
  pharmacy?: { id: string; name: string; city?: string | null } | null
  payment?: Payment | null
  delivery?: Delivery | null
  statusHistory: StatusHistoryEntry[]
}

const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'REQUESTED', label: 'Requested' },
  { value: 'PHARMACY_RESPONDED', label: 'Pharmacy Responded' },
  { value: 'PRESCRIPTION_VERIFICATION', label: 'Rx Verification' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'PREPARING', label: 'Preparing' },
  { value: 'READY_FOR_PICKUP', label: 'Ready for Pickup' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REFUNDED', label: 'Refunded' },
]

export function AdminOrders() {
  const t = useT()

  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState<string>('all')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Order | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/orders')
      setOrders(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const filtered = orders.filter((o) => {
    if (status !== 'all' && o.status !== status) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      return o.orderCode.toLowerCase().includes(q)
        || (o.patient?.user?.name || '').toLowerCase().includes(q)
        || (o.pharmacy?.name || '').toLowerCase().includes(q)
    }
    return true
  })

  const openDetail = (o: Order) => {
    setSelected(o)
    setDetailOpen(true)
  }

  const statusCounts = React.useMemo(() => {
    const m: Record<string, number> = {}
    for (const o of orders) m[o.status] = (m[o.status] || 0) + 1
    return m
  }, [orders])

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ShoppingBag className="h-5 w-5 text-primary" />
            {t('admin.orders')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Read-only view of all platform orders. Use the status filter to triage issues.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Summary tiles */}
      {!loading && !error && orders.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Card><CardContent className="p-4 bg-muted/30 rounded-lg"><div className="text-xs text-muted-foreground">Total orders</div><div className="text-xl font-semibold tabular-nums">{orders.length}</div></CardContent></Card>
          <Card><CardContent className="p-4 bg-secondary text-success rounded-lg"><div className="text-xs opacity-80">Delivered</div><div className="text-xl font-semibold tabular-nums">{statusCounts.DELIVERED || 0}</div></CardContent></Card>
          <Card><CardContent className="p-4 bg-secondary text-warning rounded-lg"><div className="text-xs opacity-80">In progress</div><div className="text-xl font-semibold tabular-nums">
            {(statusCounts.REQUESTED || 0) + (statusCounts.CONFIRMED || 0) + (statusCounts.PREPARING || 0) + (statusCounts.READY_FOR_PICKUP || 0) + (statusCounts.OUT_FOR_DELIVERY || 0) + (statusCounts.PHARMACY_RESPONDED || 0) + (statusCounts.PRESCRIPTION_VERIFICATION || 0)}
          </div></CardContent></Card>
          <Card><CardContent className="p-4 bg-destructive/10 text-destructive rounded-lg"><div className="text-xs opacity-80">Cancelled/Failed</div><div className="text-xl font-semibold tabular-nums">{(statusCounts.CANCELLED || 0) + (statusCounts.REJECTED || 0) + (statusCounts.FAILED || 0)}</div></CardContent></Card>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <Input
            placeholder="Search by order code, patient or pharmacy…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
            aria-label="Search orders"
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-[200px]" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((s) => (
              <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={search || status !== 'all' ? 'No matching orders' : 'No orders yet'}
          message={search || status !== 'all' ? 'Try adjusting your filters.' : 'Orders will appear here once patients start placing them.'}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden lg:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Patient</TableHead>
                    <TableHead>Pharmacy</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Payment</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.slice(0, 100).map((o) => (
                    <TableRow key={o.id} onClick={() => openDetail(o)} className="cursor-pointer hover:bg-accent/40">
                      <TableCell className="font-mono text-xs font-medium">{o.orderCode}</TableCell>
                      <TableCell className="text-sm">{o.patient?.user?.name || '—'}</TableCell>
                      <TableCell className="text-sm">{o.pharmacy?.name || '—'}</TableCell>
                      <TableCell><StatusBadge status={o.status} /></TableCell>
                      <TableCell className="text-right font-semibold tabular-nums"><Currency amount={o.totalAmount} /></TableCell>
                      <TableCell>
                        {o.payment ? (
                          <Badge variant="outline" className={`text-[13px] ${o.payment.status === 'SUCCESS' ? 'bg-secondary text-success border-border' : o.payment.status === 'PENDING' ? 'bg-secondary text-warning border-border' : 'bg-destructive/10 text-destructive border-destructive/40'}`}>
                            {o.payment.method} • {o.payment.status}
                          </Badge>
                        ) : '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[13px] bg-muted/40">
                          {o.fulfilmentType === 'PICKUP' ? <><Package className="h-3 w-3 mr-1" />Pickup</> : <><Truck className="h-3 w-3 mr-1" />Delivery</>}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{new Date(o.createdAt).toLocaleDateString()}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="lg:hidden grid gap-3">
            {filtered.slice(0, 100).map((o) => (
              <Card
                key={o.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(o)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(o)}
                className="cursor-pointer hover:border-primary/40 transition"
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-medium">{o.orderCode}</div>
                      <div className="text-sm font-medium truncate">{o.pharmacy?.name || '—'}</div>
                    </div>
                    <StatusBadge status={o.status} />
                  </div>
                  <div className="text-xs text-muted-foreground space-y-0.5">
                    <div className="flex items-center gap-1"><User className="h-3 w-3" />{o.patient?.user?.name || '—'}</div>
                    <div className="flex items-center gap-1"><Calendar className="h-3 w-3" />{new Date(o.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="flex items-center justify-between text-sm pt-1.5 border-t border-border/40">
                    <span className="text-muted-foreground inline-flex items-center gap-1">
                      {o.fulfilmentType === 'PICKUP' ? <><Package className="h-3.5 w-3.5" />Pickup</> : <><Truck className="h-3.5 w-3.5" />Delivery</>}
                    </span>
                    <span className="font-semibold tabular-nums"><Currency amount={o.totalAmount} /></span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShoppingBag className="h-5 w-5 text-primary" />
              <span className="font-mono text-base">{selected?.orderCode}</span>
            </DialogTitle>
            <DialogDescription>Full order details including items, payment, delivery and status timeline.</DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              {/* Status + summary */}
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <StatusBadge status={selected.status} />
                  <Badge variant="outline" className="bg-muted/40">
                    {selected.fulfilmentType === 'PICKUP' ? <><Package className="h-3 w-3 mr-1" />Pickup</> : <><Truck className="h-3 w-3 mr-1" />Delivery</>}
                  </Badge>
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Total</div>
                  <div className="text-lg font-semibold tabular-nums"><Currency amount={selected.totalAmount} /></div>
                </div>
              </div>

              {/* Patient + pharmacy */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-border/60 p-3">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1"><User className="h-3.5 w-3.5" />Patient</div>
                  <div className="text-sm font-medium">{selected.patient?.user?.name || '—'}</div>
                  <div className="text-xs text-muted-foreground">{selected.patient?.user?.email}</div>
                  {selected.patient?.user?.phone && <div className="text-xs text-muted-foreground">{selected.patient.user.phone}</div>}
                </div>
                <div className="rounded-lg border border-border/60 p-3">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1"><Store className="h-3.5 w-3.5" />Pharmacy</div>
                  <div className="text-sm font-medium">{selected.pharmacy?.name || '—'}</div>
                  {selected.pharmacy?.city && <div className="text-xs text-muted-foreground">{selected.pharmacy.city}</div>}
                </div>
              </div>

              {/* Items */}
              <div className="rounded-lg border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Medicine</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Subtotal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.items.map((it) => (
                      <TableRow key={it.id}>
                        <TableCell className="font-medium text-sm">{it.medicineName}</TableCell>
                        <TableCell className="text-right tabular-nums text-sm">{it.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums text-sm"><Currency amount={it.price} /></TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-medium"><Currency amount={it.price * it.quantity} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Pricing breakdown */}
              <div className="rounded-lg border border-border/60 p-3 space-y-1 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Medicine total</span><span className="tabular-nums"><Currency amount={selected.medicineTotal} /></span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Delivery fee</span><span className="tabular-nums"><Currency amount={selected.deliveryFee} /></span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Platform fee</span><span className="tabular-nums"><Currency amount={selected.platformFee} /></span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Tax (GST)</span><span className="tabular-nums"><Currency amount={selected.taxAmount} /></span></div>
                {selected.discountAmount > 0 && (
                  <div className="flex justify-between text-success"><span>Discount</span><span className="tabular-nums">-<Currency amount={selected.discountAmount} /></span></div>
                )}
                <div className="flex justify-between pt-1 border-t border-border/60 font-semibold"><span>Total</span><span className="tabular-nums"><Currency amount={selected.totalAmount} /></span></div>
              </div>

              {/* Payment + delivery */}
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="rounded-lg border border-border/60 p-3">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1"><CreditCard className="h-3.5 w-3.5" />Payment</div>
                  {selected.payment ? (
                    <div className="text-xs space-y-0.5">
                      <div><span className="text-muted-foreground">Method:</span> {selected.payment.method}</div>
                      <div><span className="text-muted-foreground">Status:</span> <StatusBadge status={selected.payment.status} /></div>
                      <div><span className="text-muted-foreground">Amount:</span> <Currency amount={selected.payment.amount} /></div>
                      {selected.payment.transactionId && <div className="font-mono text-[13px] text-muted-foreground">{selected.payment.transactionId}</div>}
                    </div>
                  ) : <div className="text-xs text-muted-foreground">No payment record</div>}
                </div>
                <div className="rounded-lg border border-border/60 p-3">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1"><Truck className="h-3.5 w-3.5" />Delivery</div>
                  {selected.delivery ? (
                    <div className="text-xs space-y-0.5">
                      <div><span className="text-muted-foreground">Status:</span> {selected.delivery.status}</div>
                      {selected.delivery.partnerName && <div><span className="text-muted-foreground">Partner:</span> {selected.delivery.partnerName}</div>}
                      {selected.delivery.etaMinutes != null && <div><span className="text-muted-foreground">ETA:</span> {selected.delivery.etaMinutes} min</div>}
                      {selected.delivery.otp && <div className="font-mono"><span className="text-muted-foreground">OTP:</span> <span className="font-semibold">{selected.delivery.otp}</span></div>}
                    </div>
                  ) : <div className="text-xs text-muted-foreground">No delivery record</div>}
                </div>
              </div>

              {selected.deliveryAddress && (
                <div className="rounded-lg border border-border/60 p-3">
                  <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-1"><MapPin className="h-3.5 w-3.5" />Delivery address</div>
                  <div className="text-sm">{selected.deliveryAddress}{selected.deliveryPincode ? ` — ${selected.deliveryPincode}` : ''}</div>
                </div>
              )}

              {/* Status timeline */}
              <div className="rounded-lg border border-border/60 p-3">
                <div className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mb-2"><History className="h-3.5 w-3.5" />Status timeline</div>
                {selected.statusHistory.length === 0 ? (
                  <div className="text-xs text-muted-foreground">No status changes recorded.</div>
                ) : (
                  <ol className="relative border-l border-border/60 ml-2 space-y-3">
                    {selected.statusHistory.map((h, idx) => (
                      <li key={h.id} className="ml-3 relative">
                        <span className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full bg-primary border-2 border-background" />
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge status={h.status} />
                          <span className="text-[13px] text-muted-foreground inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {new Date(h.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {h.notes && <div className="text-xs text-muted-foreground mt-1">{h.notes}</div>}
                        {idx === 0 && <div className="text-[13px] text-muted-foreground mt-0.5">Latest</div>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
