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
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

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
    return <EmptyState icon={Store} title={t('pro3.pharm.noPharmacy')} message={t('pro3.pharm.contactAdmin')} />
  }
  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={loadAll} />
  if (!dashboard) return <EmptyState icon={Store} title={t('pro3.pharm.pharmacyNotFound')} />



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
    { label: t('phdash.todaysOrders'), value: todaysOrders.length, icon: ShoppingBag, color: 'text-sw-forest bg-sw-mint', action: () => setView('ph-orders') },
    { label: t('phdash.requests'), value: openRequests.length, icon: Megaphone, color: 'text-sw-forest bg-sw-mint', action: () => setView('ph-requests') },
    { label: t('phdash.lowStock'), value: lowStockItems.length, icon: PackageX, color: 'text-destructive bg-destructive/10', action: () => setView('ph-inventory') },
    { label: t('phdash.nearExpiry'), value: nearExpiryItems.length, icon: CalendarClock, color: 'text-sw-forest bg-sw-mint', action: () => setView('ph-inventory') },
    { label: t('phdash.sales'), value: <Currency amount={todaysSales} />, icon: Coins, color: 'text-sw-forest bg-sw-mint', action: () => setView('ph-earnings') },
    { label: t('phdash.customers'), value: uniqueCustomers, icon: Users, color: 'text-sw-forest bg-sw-mint', action: () => setView('ph-customers') },
  ]

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <LicencePanel entityType="pharmacy" />
      {/* Pane head — eyebrow, title, shop line; actions right (showcase 04) */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.dashEyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            {t('phdash.title')}{' '}
            <span className="text-sw-olive">{t('pro3.pharm.dashAccent')}</span>
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-sw-muted">
            <Store className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words font-semibold text-sw-forest">{dashboard.pharmacy.name}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-sw-lime px-3 py-1 text-[13px] font-extrabold text-sw-forest">
              <TrendingUp className="h-4 w-4" aria-hidden /> {dashboard.pharmacy.rating.toFixed(1)} ★
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-3 py-1 text-[13px] font-extrabold text-sw-forest">
              <span aria-hidden className="size-2 rounded-full bg-sw-olive" />
              <span className="tabular-nums">{openRequests.length + orders.filter((o) => o.status === 'REQUESTED').length}</span>
              {t('pharmv2.queueWaiting')}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="font-bold" onClick={loadAll} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('ph-inventory-add')}>
            {t('phdash.addInventory')}
          </ArrowButton>
        </div>
      </div>

      {/* KPI ledger strip — hairline cells, one hero numeral (showcase kpi-row) */}
      <div className="overflow-hidden rounded-[22px] border border-sw-hairline bg-sw-card">
        <div className="grid grid-cols-2 gap-px bg-sw-hairline sm:grid-cols-3 xl:grid-cols-6">
          {stats.map((s, i) => (
            <div
              key={i}
              role="button"
              tabIndex={0}
              onClick={s.action}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && s.action()}
              className="pressable min-w-0 cursor-pointer bg-sw-card p-4 transition-[background-color,transform] duration-200 ease-out hover:bg-sw-sage motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
            >
              <div className="flex items-center gap-1.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                <s.icon className="h-4 w-4 shrink-0 text-sw-olive" aria-hidden />
                <span className="min-w-0 break-words">{s.label}</span>
              </div>
              <div className={`mt-1 break-words font-extrabold leading-[1.15] tabular-nums tracking-[-0.02em] ${i === 0 ? 'text-[36px] text-sw-forest' : 'text-[28px]'} ${s.label === t('phdash.lowStock') && lowStockItems.length > 0 ? 'text-destructive' : 'text-sw-forest'}`}>{s.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Token Lookup for Clinic Pharmacies */}
      {dashboard.pharmacy.ownerDoctorId && (
        <Card className="rounded-[22px] border-transparent bg-sw-mint shadow-none">
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4 justify-between">
            <div>
              <h3 className="flex items-center gap-2 text-xl font-bold tracking-[-0.02em] text-sw-forest">
                <Tag className="h-5 w-5 text-sw-forest" aria-hidden />
                {t('pro3.pharm.tokenTitle')}
              </h3>
              <p className="text-base text-sw-muted mt-1">
                {t('pro3.pharm.tokenHint')}
              </p>
            </div>
            <div className="flex w-full sm:w-auto items-center gap-2">
              <Input 
                placeholder={t('pro3.pharm.tokenPlaceholder')} aria-label={t('pro3.pharm.tokenTitle')} 
                value={tokenInput} 
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTokenLookup()}
                className="min-h-14 min-w-0 flex-1 rounded-full bg-sw-card text-base sm:max-w-[220px]"
              />
              <Button onClick={handleTokenLookup} disabled={tokenLoading || !tokenInput.trim()}>
                {tokenLoading ? <RefreshCw className="h-5 w-5 animate-spin" aria-hidden /> : <Search className="h-5 w-5" aria-hidden />}
                {t('pro3.pharm.tokenLookup')}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.queueEyebrow')}</Eyebrow>
          <h2 className="mt-1 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">{t('pro3.pharm.queueTitle')} <span className="text-sw-olive">{t('pro3.pharm.queueAccent')}</span></h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-3 py-1 text-[13px] font-extrabold text-sw-forest">
          <span aria-hidden className="size-2 animate-pulse rounded-full bg-sw-forest motion-reduce:animate-none" />
          {t('pharmv2.live')}
        </span>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-5">
        {/* Today's orders — table on laptop, cards on phone (showcase 04) */}
        <Card className="min-w-0 rounded-[22px] border-sw-hairline bg-sw-card shadow-none lg:col-span-3">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-sw-olive" aria-hidden />
                {t('phdash.todaysOrders')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-12 rounded-full text-base font-semibold text-sw-forest"
                onClick={() => setView('ph-orders')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {todaysOrders.length === 0 ? (
              <EmptyState icon={ShoppingBag} title={t('pro3.pharm.noOrdersToday')} message={t('pro3.pharm.noOrdersTodayHint')} />
            ) : (
              <>
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full border-collapse text-base">
                  <thead>
                    <tr className="border-b border-sw-hairline text-start">
                      <th scope="col" className="px-2 py-2 text-start text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.queueTitle')}</th>
                      <th scope="col" className="px-2 py-2 text-start text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.patient')}</th>
                      <th scope="col" className="px-2 py-2 text-start text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.amount')}</th>
                      <th scope="col" className="px-2 py-2 text-start text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.status')}</th>
                      <th scope="col" className="px-2 py-2"><span className="sr-only">{t('common.viewAll')}</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sw-sage">
                    {todaysOrders.slice(0, 5).map((o) => (
                      <tr key={o.id} className="transition-[background-color] duration-200 ease-out hover:bg-sw-sage">
                        <td className="px-2 py-3">
                          <span className="font-bold text-sw-forest">{o.orderCode}</span>
                          <span className="block text-sm tabular-nums text-sw-muted">{new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {t('pro3.pharm.itemCount', { n: o.items?.length || 0 })}</span>
                        </td>
                        <td className="max-w-[180px] truncate px-2 py-3">{o.patient?.user?.name || t('pro3.pharm.patient')}</td>
                        <td className="px-2 py-3 font-extrabold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></td>
                        <td className="px-2 py-3"><StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} /></td>
                        <td className="px-2 py-3 text-end">
                          <Button size="sm" variant={o.status === 'REQUESTED' ? 'default' : 'outline'} arrowChip={o.status === 'REQUESTED'} className="font-extrabold" onClick={() => setView('ph-order-detail', { id: o.id })}>
                            {o.status === 'REQUESTED' ? t('phdash.acceptOrder') : t('common.viewAll')}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-2 lg:hidden">
                {todaysOrders.slice(0, 5).map((o) => (
                  <div
                    key={o.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setView('ph-order-detail', { id: o.id })}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-order-detail', { id: o.id })}
                    className="pressable cursor-pointer rounded-[20px] border border-sw-hairline bg-sw-card p-4 transition-[color,background-color,border-color,transform] duration-200 ease-out hover:border-sw-olive/50 hover:bg-sw-sage motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-lg font-bold text-sw-forest">{o.orderCode}</div>
                        <div className="text-sm text-sw-muted truncate">
                          {o.patient?.user?.name || t('pro3.pharm.patient')} · {t('pro3.pharm.itemCount', { n: o.items?.length || 0 })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge status={o.status} label={t(`order.status.${o.status}`) || o.status} />
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1 text-sm text-sw-muted">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-4 w-4 shrink-0" aria-hidden /> {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span className="text-xl font-extrabold tabular-nums text-sw-forest"><Currency amount={o.totalAmount} /></span>
                    </div>
                  </div>
                ))}
              </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Open requests */}
        <Card className="min-w-0 rounded-[22px] border-sw-hairline bg-sw-card shadow-none lg:col-span-2">
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-sw-olive" aria-hidden />
                {t('pro3.pharm.openRequests')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-12 rounded-full text-base font-semibold text-sw-forest"
                onClick={() => setView('ph-requests')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {openRequests.length === 0 ? (
              <EmptyState icon={Megaphone} title={t('pro3.pharm.noOpenRequests')} message={t('pro3.pharm.noOpenRequestsHint')} />
            ) : (
              <div className="space-y-2">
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
                      className="pressable cursor-pointer rounded-[20px] border border-sw-hairline bg-sw-card p-4 transition-[color,background-color,border-color,transform] duration-200 ease-out hover:border-sw-olive/50 hover:bg-sw-sage motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-lg font-bold text-sw-forest">{r.medicineName}</div>
                          <div className="text-sm text-sw-muted">{t('pro3.pharm.qtyLabel', { n: r.quantity })} · {r.patient?.user?.name || t('pro3.pharm.patient')}</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusBadge status={r.status} label={t(`req.status.${r.status}`) || r.status} />
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1 text-sm text-sw-muted">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-4 w-4 shrink-0" aria-hidden /> {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="font-semibold text-sw-forest">
                          {alreadyResponded ? t('phdash.responded') : t('phdash.respond')} · {t('pro3.pharm.responseCount', { n: respCount })}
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

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Low stock alert */}
        <Card className={`rounded-[22px] bg-sw-card shadow-none ${lowStockItems.length > 0 ? 'border-sw-olive/50' : 'border-sw-hairline'}`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden />
                {t('phdash.lowStock')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-12 rounded-full text-base font-semibold text-sw-forest"
                onClick={() => setView('ph-inventory')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {lowStockItems.length === 0 ? (
              <EmptyState icon={Package} title={t('pro3.pharm.noLowStock')} message={t('pro3.pharm.noLowStockHint')} />
            ) : (
              <div className="space-y-2">
                {lowStockItems.slice(0, 5).map((inv) => (
                  <div
                    key={inv.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setView('ph-inventory')}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-inventory')}
                    className="pressable cursor-pointer rounded-[20px] border border-sw-hairline bg-sw-card p-4 transition-[color,background-color,border-color,transform] duration-200 ease-out hover:border-sw-olive/50 hover:bg-sw-sage motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-bold text-base truncate flex items-center gap-1.5">
                          <Pill className="h-4 w-4 shrink-0 text-sw-olive" aria-hidden />
                          {inv.medicine.name}
                        </div>
                        <div className="text-sm text-sw-muted flex items-center gap-2 mt-0.5">
                          <AvailabilityPill status={inv.availabilityStatus} t={t} />
                          {inv.batchNumber && <span>{t('pro3.pharm.batchLabel', { batch: inv.batchNumber })}</span>}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-extrabold tabular-nums ${
                        inv.quantity === 0 ? 'bg-destructive/10 text-destructive' : 'bg-sw-mint text-sw-forest'
                      }`}>
                        {t('pro3.pharm.leftCount', { n: inv.quantity })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Near expiry alert */}
        <Card className={`rounded-[22px] border-sw-hairline bg-sw-card shadow-none ${nearExpiryItems.length > 0 ? 'border-destructive/50' : ''}`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center justify-between">
              <span className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 shrink-0 text-destructive" aria-hidden />
                {t('phdash.nearExpiry')}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-12 rounded-full text-base font-semibold text-sw-forest"
                onClick={() => setView('ph-inventory')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {nearExpiryItems.length === 0 ? (
              <EmptyState icon={CalendarClock} title={t('pro3.pharm.noNearExpiry')} message={t('pro3.pharm.noNearExpiryHint')} />
            ) : (
              <div className="space-y-2">
                {nearExpiryItems.slice(0, 5).map((inv) => {
                  const days = daysUntil(inv.expiryDate)
                  const tone = days < 30 ? 'rose' : 'amber'
                  return (
                    <div
                      key={inv.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setView('ph-inventory')}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('ph-inventory')}
                      className={`pressable cursor-pointer rounded-[20px] border p-4 transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-mint focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 sm:p-5 ${
                        tone === 'rose' ? 'border-destructive/30 bg-destructive/5' : 'border-sw-hairline bg-sw-sage'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-base truncate flex items-center gap-1.5">
                            <CalendarClock className={`h-4 w-4 shrink-0 ${tone === 'rose' ? 'text-destructive' : 'text-sw-olive'}`} />
                            {inv.medicine.name}
                          </div>
                          <div className="text-sm text-sw-muted mt-0.5">
                            {inv.batchNumber && <span>{t('pro3.pharm.batchLabel', { batch: inv.batchNumber })} · </span>}
                            {t('pro3.pharm.qtyLabel', { n: inv.quantity })}
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-3 py-1 text-[13px] font-extrabold tabular-nums ${
                          tone === 'rose' ? 'bg-destructive/10 text-destructive' : 'bg-sw-mint text-sw-forest'
                        }`}>
                          {t('pro3.pharm.dayCount', { n: days })}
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
      <p className="flex items-center gap-1 pt-1 text-sm text-sw-muted">
        <Freshness updatedAt={new Date().toISOString()} /> • {t('pro3.pharm.dashLiveNote')}
      </p>

      {/* Token Result Dialog */}
      <Dialog open={!!tokenResult} onOpenChange={(open) => !open && setTokenResult(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
              {t('pro3.pharm.prescriptionNo', { token: tokenResult?.tokenNumber ?? '' })}
            </DialogTitle>
            <DialogDescription>
              {t('pro3.pharm.prescribedBy', { doctor: tokenResult?.doctorName ?? '' })}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-3">
            <div className="rounded-[20px] border border-sw-hairline bg-sw-sage p-4">
              <h4 className="mb-2 text-lg font-bold text-sw-forest">{t('pro3.pharm.prescribedMedicines')}</h4>
              {tokenResult?.items?.length > 0 ? (
                <ul className="space-y-2 text-base text-sw-ink">
                  {tokenResult.items.map((item: any, idx: number) => (
                    <li key={idx} className="flex justify-between border-b border-sw-hairline pb-1 last:border-0 last:pb-0">
                      <span>{item.medicineName} {item.strength && `(${item.strength})`}</span>
                      <span className="font-bold">{t('pro3.pharm.qtyLabel', { n: item.quantity })}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-base text-sw-muted">{t('pro3.pharm.noItemsFound')}</p>
              )}
            </div>

            {tokenResult?.discountAmount > 0 && (
              <div className="flex items-center justify-between rounded-[20px] bg-sw-mint px-4 py-3 text-base text-sw-forest">
                <span className="font-bold">{t('pro3.pharm.doctorDiscount')}</span>
                <span className="text-xl font-bold tabular-nums"><Currency amount={tokenResult.discountAmount} /></span>
              </div>
            )}
            
            {tokenResult?.notes && (
              <div className="text-base">
                <span className="font-medium text-sw-muted">{t('pro3.pharm.notesLabel')} </span>
                {tokenResult.notes}
              </div>
            )}
          </div>
          
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setTokenResult(null)}>{t('pro3.pharm.close')}</Button>
            <Button onClick={() => {
              setTokenResult(null);
              toast.success(t('pro3.pharm.billingStarted', { token: tokenResult?.tokenNumber ?? '' }));
            }}>{t('pro3.pharm.createBill')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AiOpsPanel variant="pharmacy" />
      <PharmacyColdChain />
    </div>
  )



}
