'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Truck, Package, MapPin, Clock, ChevronRight, RefreshCw, Wallet,
  CheckCircle2, Navigation, AlertTriangle, ShieldCheck, Phone, Store,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface DeliveryRow {
  id: string
  status: string // ASSIGNED, ACCEPTED, AT_PHARMACY, PICKED_UP, IN_TRANSIT, ARRIVED, DELIVERED
  partnerName: string | null
  partnerPhone: string | null
  etaMinutes: number | null
  otp: string | null
}

interface Pharmacy {
  id: string
  name: string
  address: string
  city: string | null
  pincode: string | null
}

interface Patient {
  user?: { name: string; phone?: string | null } | null
  address?: string | null
  pincode?: string | null
}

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
  fulfilmentType: string
  totalAmount: number
  deliveryAddress: string | null
  deliveryPincode: string | null
  createdAt: string
  updatedAt: string
  items: OrderItem[]
  pharmacy: Pharmacy
  patient: Patient | null
  delivery: DeliveryRow | null
}

// Delivery-side status flow (matches the API route's DELIVERY_FLOW).
const DELIVERY_NEXT: Record<string, string | null> = {
  ASSIGNED: 'ACCEPTED',
  ACCEPTED: 'AT_PHARMACY',
  AT_PHARMACY: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'ARRIVED',
  ARRIVED: 'DELIVERED',
  DELIVERED: null,
}

// Maps a delivery status to a colored badge class.
const DELIVERY_STATUS_BADGE: Record<string, string> = {
  ASSIGNED: 'bg-amber-100 text-amber-800 border-amber-200',
  ACCEPTED: 'bg-amber-100 text-amber-800 border-amber-200',
  AT_PHARMACY: 'bg-teal-100 text-teal-800 border-teal-200',
  PICKED_UP: 'bg-teal-100 text-teal-800 border-teal-200',
  IN_TRANSIT: 'bg-teal-100 text-teal-800 border-teal-200',
  ARRIVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  DELIVERED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
}

function isToday(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

export function DeliveryDashboard() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [refreshedAt, setRefreshedAt] = React.useState<string>(new Date().toISOString())
  const [busyOrderId, setBusyOrderId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Order[]; total: number }>('/delivery/orders')
      setOrders(data.items || [])
      setRefreshedAt(new Date().toISOString())
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Polling refresh — the delivery partner's dashboard may not be subscribed
  // to every order channel via socket, so a 30-second poll keeps the list fresh.
  React.useEffect(() => {
    const interval = setInterval(load, 30000)
    return () => clearInterval(interval)
  }, [load])

  // Live updates (best-effort — fires when this client receives an order or
  // delivery socket event, e.g. after opening the order detail screen which
  // subscribes to that order's channel).
  React.useEffect(() => {
    const handler = () => { load() }
    window.addEventListener('swasth:order-status', handler)
    window.addEventListener('swasth:delivery-update', handler as EventListener)
    return () => {
      window.removeEventListener('swasth:order-status', handler)
      window.removeEventListener('swasth:delivery-update', handler as EventListener)
    }
  }, [load])

  // Quick-action: advance one step in the delivery flow.
  const advance = async (order: Order) => {
    const current = order.delivery?.status || 'ASSIGNED'
    const next = DELIVERY_NEXT[current]
    if (!next) return
    setBusyOrderId(order.id)
    try {
      // For DELIVERED the partner must enter OTP — route them to the detail screen.
      if (next === 'DELIVERED') {
        setView('del-order-detail', { id: order.id })
        toast.info(t('delivery.otpRequired'))
        return
      }
      await api.post(`/delivery/orders/${order.id}/status`, { status: next })
      toast.success(t(`delivery.status.${next}`) || next)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusyOrderId(null)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  // Stats — delivered today counts DELIVERED orders from this dashboard session.
  // The API only returns READY_FOR_PICKUP + OUT_FOR_DELIVERY, so "delivered today"
  // is approximated as a mock earnings-related number (per spec — "earnings (mock)").
  const activeCount = orders.length
  const inTransitCount = orders.filter((o) => {
    const s = o.delivery?.status || ''
    return ['PICKED_UP', 'IN_TRANSIT', 'ARRIVED'].includes(s)
  }).length
  // Mock earnings: ₹10 per delivered order (placeholder until real earnings API exists).
  const deliveredTodayMock = 3
  const earningsMock = deliveredTodayMock * 40

  const stats = [
    { label: t('delivery.assignedToday'), value: activeCount, icon: Package, color: 'text-emerald-700 bg-emerald-50' },
    { label: t('delivery.inTransit'), value: inTransitCount, icon: Truck, color: 'text-teal-700 bg-teal-50' },
    { label: t('delivery.deliveredToday'), value: deliveredTodayMock, icon: CheckCircle2, color: 'text-emerald-700 bg-emerald-50' },
    { label: t('delivery.earnings'), value: <Currency amount={earningsMock} />, icon: Wallet, color: 'text-amber-700 bg-amber-50' },
  ]

  return (
    <div className="space-y-4 pb-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Truck className="h-5 w-5 text-primary" />
            {t('delivery.dashboard')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('delivery.dashboardSubtitle')}</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.retry')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.retry')}</span>
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <Card key={i}>
            <CardContent className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{s.label}</span>
                <span className={`h-7 w-7 rounded-md flex items-center justify-center ${s.color}`}>
                  <s.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="text-xl font-semibold tabular-nums">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Active deliveries list */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center justify-between">
            <span className="flex items-center gap-2">
              <Navigation className="h-4 w-4 text-primary" />
              {t('delivery.activeDeliveries')}
            </span>
            <span className="text-xs text-muted-foreground font-normal">{activeCount} {t('delivery.active')}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {orders.length === 0 ? (
            <EmptyState
              icon={Truck}
              title={t('delivery.emptyTitle')}
              message={t('delivery.emptyMsg')}
            />
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {orders.map((o) => {
                const deliveryStatus = o.delivery?.status || 'ASSIGNED'
                const next = DELIVERY_NEXT[deliveryStatus]
                const badgeClass = DELIVERY_STATUS_BADGE[deliveryStatus] || 'bg-muted text-muted-foreground border-border'
                const isBusy = busyOrderId === o.id
                return (
                  <div
                    key={o.id}
                    className="rounded-lg border border-border/60 p-3 hover:border-primary/40 hover:bg-accent/40 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setView('del-order-detail', { id: o.id })}
                        className="min-w-0 flex-1 text-left"
                        aria-label={`${t('common.viewDetails')} ${o.orderCode}`}
                      >
                        <div className="font-medium text-sm truncate">{o.orderCode}</div>
                        <div className="text-xs text-muted-foreground truncate flex items-center gap-1">
                          <Store className="h-3 w-3 shrink-0" />
                          {o.pharmacy?.name || 'Pharmacy'}
                          <span className="text-muted-foreground/60">•</span>
                          <span>{o.patient?.user?.name || 'Patient'}</span>
                        </div>
                        <div className="text-xs text-muted-foreground truncate mt-0.5 flex items-center gap-1">
                          <MapPin className="h-3 w-3 shrink-0" />
                          {o.deliveryAddress || o.deliveryPincode || '—'}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {o.delivery?.etaMinutes != null
                            ? `${o.delivery.etaMinutes} ${t('delivery.min')}`
                            : t('delivery.etaNA')}
                        </div>
                      </button>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${badgeClass}`}>
                          {t(`delivery.status.${deliveryStatus}`) || deliveryStatus}
                        </span>
                        {next ? (
                          <Button
                            size="sm"
                            variant={next === 'DELIVERED' ? 'default' : 'outline'}
                            onClick={() => advance(o)}
                            disabled={isBusy}
                            className="h-7 text-xs"
                          >
                            {t(`delivery.action.${next}`) || next}
                            <ChevronRight className="h-3 w-3" />
                          </Button>
                        ) : (
                          <span className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> {t('delivery.status.DELIVERED')}
                          </span>
                        )}
                      </div>
                    </div>
                    {/* Patient call shortcut */}
                    {o.patient?.user?.phone && (
                      <div className="pt-2 mt-2 border-t border-border/40 flex items-center justify-between">
                        <a
                          href={`tel:${o.patient.user.phone}`}
                          className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="h-3 w-3" /> {o.patient.user.phone}
                        </a>
                        <span className="text-[11px] text-muted-foreground">{o.items?.length || 0} item{(o.items?.length || 0) > 1 ? 's' : ''}</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Earnings note */}
      <Card>
        <CardContent className="p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            {t('delivery.earningsNote')}
          </div>
          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 text-amber-600" />
            {t('delivery.otpReminder')}
          </div>
          <div className="text-[11px] text-muted-foreground">
            <Freshness updatedAt={refreshedAt} /> · {t('delivery.liveNote')}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
