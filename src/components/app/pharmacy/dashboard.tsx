'use client'

import dynamic from 'next/dynamic'

const PharmacyColdChain = dynamic(() => import('./cold-chain').then(m => m.PharmacyColdChain), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  ShoppingBag, Megaphone, Package, AlertTriangle, CalendarClock,
  Users, Coins, RefreshCw, ChevronRight, Store, Clock, TrendingUp,
  PackageX, Pill,
} from 'lucide-react'
import { LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness, AvailabilityPill } from '@/components/app/common/states'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { Search, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { LicencePanel } from '@/components/app/common/licence-panel'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'

interface Pharmacy { ownerDoctorId?: string | null;
  id: string
  name: string
  address: string
  city: string | null
  rating: number
}

interface InventoryItem {
  id: string
  medicineId: string
  batchNumber: string | null
  expiryDate: string | null
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  updatedAt: string
  medicine: {
    id: string
    name: string
    genericName: string | null
    manufacturer: string | null
    prescriptionRequired: boolean
  }
}

interface Summary {
  totalSkus: number
  inStock: number
  lowStock: number
  nearExpiry: number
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
  createdAt: string
  items: OrderItem[]
  patient?: { user?: { name: string } } | null
}

interface ResponseRow {
  id: string
  pharmacyId: string
  status: string
}

interface MedicineRequest {
  id: string
  medicineName: string
  quantity: number
  status: string
  radiusKm: number
  notes: string | null
  createdAt: string
  patient?: { user?: { name: string } } | null
  responses?: ResponseRow[]
}

interface PharmacyDashboard {
  pharmacy: Pharmacy
  inventory: InventoryItem[]
  summary: Summary
}

const LOW_STOCK_THRESHOLD = 5
const NEAR_EXPIRY_DAYS = 90

function isToday(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
}

function daysUntil(iso: string | null) {
  if (!iso) return Infinity
  const d = new Date(iso).getTime()
  return Math.floor((d - Date.now()) / 86400000)
}

export function PhDashboard() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [dashboard, setDashboard] = React.useState<PharmacyDashboard | null>(null)
  const [orders, setOrders] = React.useState<Order[]>([])
  const [requests, setRequests] = React.useState<MedicineRequest[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [tokenInput, setTokenInput] = React.useState('')
  const [tokenLoading, setTokenLoading] = React.useState(false)
  const [tokenResult, setTokenResult] = React.useState<any>(null)

  const loadDashboard = React.useCallback(async () => {
    if (!pharmacyId) return
    try {
      const data = await api.get<{ pharmacy: Pharmacy; inventory: InventoryItem[]; summary: Summary }>(
        `/pharmacies/${pharmacyId}`
      )
      setDashboard({ pharmacy: data.pharmacy, inventory: data.inventory, summary: data.summary })
    } catch (e: any) {
      throw e
    }
  }, [pharmacyId])

  const loadOrders = React.useCallback(async () => {
    if (!pharmacyId) return
    const data = await api.get<{ items: Order[] }>('/orders')
    setOrders(data.items || [])
  }, [pharmacyId])

  const loadRequests = React.useCallback(async () => {
    if (!pharmacyId) return
    const data = await api.get<{ items: MedicineRequest[] }>('/medicine-requests')
    setRequests(data.items || [])
  }, [pharmacyId])

  const loadAll = React.useCallback(async () => {
    if (!pharmacyId) return
    setLoading(true)
    setError(null)
    try {
      await Promise.all([loadDashboard(), loadOrders(), loadRequests()])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [pharmacyId, loadDashboard, loadOrders, loadRequests])

  React.useEffect(() => { loadAll() }, [loadAll])

  // Live updates
  React.useEffect(() => {
    const handler = () => { loadOrders(); loadRequests() }
    window.addEventListener('swasth:request-new', handler)
    window.addEventListener('swasth:request-response', handler)
    window.addEventListener('swasth:order-status', handler)
    return () => {
      window.removeEventListener('swasth:request-new', handler)
      window.removeEventListener('swasth:request-response', handler)
      window.removeEventListener('swasth:order-status', handler)
    }
  }, [loadOrders, loadRequests])

  if (!pharmacyId) {
    return <EmptyState icon={Store} title="No pharmacy linked to your account" message="Please contact an admin." />
  }
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={loadAll} />
  if (!dashboard) return <EmptyState icon={Store} title="Pharmacy not found" />



  const handleTokenLookup = async () => {
    if (!tokenInput.trim()) return
    setTokenLoading(true)
    try {
      const res = await api.get<{prescription: any}>('/pharmacy/token-lookup?token=' + tokenInput.trim())
      // Create bill
      setTokenResult(res.prescription)
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setTokenLoading(false)
    }
  }

  const todaysOrders = orders.filter((o) => isToday(o.createdAt))
  const openRequests = requests.filter((r) => r.status === 'OPEN' || r.status === 'RESPONDED')
  const lowStockItems = dashboard.inventory.filter(
    (i) => i.quantity <= LOW_STOCK_THRESHOLD && i.availabilityStatus !== 'OUT_OF_STOCK'
  )
  const nearExpiryItems = dashboard.inventory.filter((i) => {
    const days = daysUntil(i.expiryDate)
    return days >= 0 && days < NEAR_EXPIRY_DAYS
  })
  const todaysSales = todaysOrders
    .filter((o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED' && o.status !== 'FAILED')
    .reduce((sum, o) => sum + (o.totalAmount || 0), 0)
  const uniqueCustomers = new Set(orders.map((o) => o.patient?.user?.name).filter(Boolean)).size

  const stats = [
    { label: t('phdash.todaysOrders'), value: todaysOrders.length, icon: ShoppingBag, color: 'text-primary bg-accent', action: () => setView('ph-orders') },
    { label: t('phdash.requests'), value: openRequests.length, icon: Megaphone, color: 'text-haldi-ink bg-secondary', action: () => setView('ph-requests') },
    { label: t('phdash.lowStock'), value: lowStockItems.length, icon: PackageX, color: 'text-destructive bg-destructive/10', action: () => setView('ph-inventory') },
    { label: t('phdash.nearExpiry'), value: nearExpiryItems.length, icon: CalendarClock, color: 'text-haldi-ink bg-secondary', action: () => setView('ph-inventory') },
    { label: t('phdash.sales'), value: <Currency amount={todaysSales} />, icon: Coins, color: 'text-primary bg-accent', action: () => setView('ph-earnings') },
    { label: t('phdash.customers'), value: uniqueCustomers, icon: Users, color: 'text-info bg-accent', action: () => setView('ph-customers') },
  ]

  return (
    <div className="space-y-4 pb-4">
      <LicencePanel entityType="pharmacy" />
      {/* Header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Store className="h-5 w-5 text-primary" />
            {t('phdash.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
            <Store className="h-3 w-3" />
            {dashboard.pharmacy.name}
            <span className="text-muted-foreground/60">ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢</span>
            <span className="inline-flex items-center gap-0.5">
              <TrendingUp className="h-3 w-3" /> {dashboard.pharmacy.rating.toFixed(1)} ÃƒÂ¢Ã‹Å“Ã¢â‚¬Â¦
            </span>
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAll} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Token Lookup for Clinic Pharmacies */}
      {dashboard.pharmacy.ownerDoctorId && (
        <Card className="border-primary/20 bg-primary/5">
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
            <div>
              <h3 className="font-semibold text-primary flex items-center gap-2">
                <Tag className="h-4 w-4" />
                Clinic Walk-in Queue (Token)
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                Lookup prescriptions routed directly from your doctor's clinic using the token number.
              </p>
            </div>
            <div className="flex w-full sm:w-auto items-center gap-2">
              <Input 
                placeholder="e.g. TK-12345" 
                value={tokenInput} 
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTokenLookup()}
                className="bg-background max-w-[200px]"
              />
              <Button onClick={handleTokenLookup} disabled={tokenLoading || !tokenInput.trim()}>
                {tokenLoading ? <RefreshCw className="h-4 w-4 animate-spin mr-2" /> : <Search className="h-4 w-4 mr-2" />}
                Lookup
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {stats.map((s, i) => (
          <Card
            key={i}
            role="button"
            tabIndex={0}
            onClick={s.action}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && s.action()}
            className="pressable cursor-pointer hover:border-haldi hover:shadow-lift"
          >
            <CardContent className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{s.label}</span>
                <span className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${s.color}`}>
                  <s.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="text-xl font-semibold tabular-nums">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Today's orders */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-primary" />
                {t('phdash.todaysOrders')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setView('ph-orders')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {todaysOrders.length === 0 ? (
              <EmptyState icon={ShoppingBag} title="No orders today" message="New orders will appear here live." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {todaysOrders.slice(0, 5).map((o) => (
                  <div
                    key={o.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setView('ph-order-detail', { id: o.id })}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-order-detail', { id: o.id })}
                    className="rounded-2xl border border-rekha bg-card p-4 cursor-pointer hover:border-primary/40 hover:bg-accent/40 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{o.orderCode}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {o.patient?.user?.name || 'Patient'} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ {o.items?.length || 0} item{(o.items?.length || 0) > 1 ? 's' : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="font-semibold text-foreground"><Currency amount={o.totalAmount} /></span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Open requests */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-primary" />
                Open medicine requests
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setView('ph-requests')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {openRequests.length === 0 ? (
              <EmptyState icon={Megaphone} title="No open requests" message="Patient broadcasts will appear here live." />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {openRequests.slice(0, 5).map((r) => {
                  const respCount = (r.responses || []).length
                  const alreadyResponded = (r.responses || []).some((x) => x.pharmacyId === pharmacyId)
                  return (
                    <div
                      key={r.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setView('ph-request-detail', { id: r.id })}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-request-detail', { id: r.id })}
                      className="rounded-2xl border border-rekha bg-card p-4 cursor-pointer hover:border-primary/40 hover:bg-accent/40 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm truncate">{r.medicineName}</div>
                          <div className="text-xs text-muted-foreground">Qty: {r.quantity} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ {r.patient?.user?.name || 'Patient'}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className={alreadyResponded ? 'text-primary' : 'text-haldi-ink'}>
                          {alreadyResponded ? t('phdash.responded') : t('phdash.respond')} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ {respCount} resp{respCount !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Low stock alert */}
        <Card className={lowStockItems.length > 0 ? 'border-haldi' : ''}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2 text-haldi-ink">
                <AlertTriangle className="h-4 w-4" />
                {t('phdash.lowStock')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setView('ph-inventory')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {lowStockItems.length === 0 ? (
              <EmptyState icon={Package} title="No low-stock items" message="All inventory levels are healthy." />
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {lowStockItems.map((inv) => (
                  <div
                    key={inv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setView('ph-inventory')}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-inventory')}
                    className="rounded-lg border border-rekha bg-secondary/50 p-3 cursor-pointer hover:bg-secondary/60 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm truncate flex items-center gap-1.5">
                          <Pill className="h-3 w-3 text-haldi-ink" />
                          {inv.medicine.name}
                        </div>
                        <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                          <AvailabilityPill status={inv.availabilityStatus} t={t} />
                          {inv.batchNumber && <span>Batch: {inv.batchNumber}</span>}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${
                        inv.quantity === 0 ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-haldi-ink'
                      }`}>
                        {inv.quantity} left
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Near expiry alert */}
        <Card className={nearExpiryItems.length > 0 ? 'border-destructive/50' : ''}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2 text-destructive">
                <CalendarClock className="h-4 w-4" />
                {t('phdash.nearExpiry')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setView('ph-inventory')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {nearExpiryItems.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No near-expiry items" message="All stock has comfortable shelf life." />
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {nearExpiryItems.map((inv) => {
                  const days = daysUntil(inv.expiryDate)
                  const tone = days < 30 ? 'rose' : 'amber'
                  return (
                    <div
                      key={inv.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setView('ph-inventory')}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-inventory')}
                      className={`rounded-lg border p-3 cursor-pointer hover:bg-accent/40 transition ${
                        tone === 'rose' ? 'border-destructive/30 bg-destructive/5' : 'border-rekha bg-secondary/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm truncate flex items-center gap-1.5">
                            <CalendarClock className={`h-3 w-3 ${tone === 'rose' ? 'text-destructive' : 'text-haldi-ink'}`} />
                            {inv.medicine.name}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {inv.batchNumber && <span>Batch: {inv.batchNumber} ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¢ </span>}
                            Qty: {inv.quantity}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${
                          tone === 'rose' ? 'bg-destructive/10 text-destructive' : 'bg-secondary text-haldi-ink'
                        }`}>
                          {days} day{days !== 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Footer note */}
      <p className="text-[13px] text-muted-foreground flex items-center gap-1 pt-1">
        <Freshness updatedAt={new Date().toISOString()} /> • Dashboard auto-refreshes on live order/request events.
      </p>

      {/* Token Result Dialog */}
      <Dialog open={!!tokenResult} onOpenChange={(open) => !open && setTokenResult(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pill className="h-5 w-5 text-primary" />
              Prescription {tokenResult?.tokenNumber}
            </DialogTitle>
            <DialogDescription>
              Prescribed by Dr. {tokenResult?.doctorName}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-3">
            <div className="rounded-lg border bg-accent/20 p-3">
              <h4 className="text-sm font-semibold mb-2">Prescribed Medicines</h4>
              {tokenResult?.items?.length > 0 ? (
                <ul className="space-y-2 text-sm">
                  {tokenResult.items.map((item: any, idx: number) => (
                    <li key={idx} className="flex justify-between border-b border-border/50 pb-1 last:border-0 last:pb-0">
                      <span>{item.medicineName} {item.strength && `(${item.strength})`}</span>
                      <span className="font-medium">Qty: {item.quantity}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No items found.</p>
              )}
            </div>

            {tokenResult?.discountAmount > 0 && (
              <div className="flex justify-between items-center bg-accent text-primary p-2 rounded border border-rekha text-sm">
                <span className="font-medium">Doctor's Discount applied:</span>
                <span className="font-bold"><Currency amount={tokenResult.discountAmount} /></span>
              </div>
            )}
            
            {tokenResult?.notes && (
              <div className="text-sm">
                <span className="font-medium text-muted-foreground">Notes: </span>
                {tokenResult.notes}
              </div>
            )}
          </div>
          
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setTokenResult(null)}>Close</Button>
            <Button onClick={() => {
              setTokenResult(null);
              toast.success(`Started billing for Token ${tokenResult?.tokenNumber}`);
            }}>Create Bill</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AiOpsPanel variant="pharmacy" />
      <PharmacyColdChain />
    </div>
  )



}
