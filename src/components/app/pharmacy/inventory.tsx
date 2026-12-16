'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { usePharmacyInventory } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Package, RefreshCw, Plus, Minus, AlertTriangle, Search, Pill, PlusCircle,
  Loader2, CalendarClock, UploadCloud,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, AvailabilityPill, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { useUiMode, ProToolbar, ProBarChart } from '@/components/app/common/pro-mode'
import { applyProFilter, countBy, statusOptions, type ProSort } from '@/lib/ui-mode'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'


interface Medicine {
  id: string
  name: string
  genericName: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  prescriptionRequired: boolean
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
  medicine: Medicine
}

const NEAR_EXPIRY_DAYS = 90

function daysUntil(iso: string | null) {
  if (!iso) return Infinity
  const d = new Date(iso).getTime()
  return Math.floor((d - Date.now()) / 86400000)
}

function rowTone(inv: InventoryItem): 'green' | 'amber' | 'red' | 'red-expiry' {
  if (inv.availabilityStatus === 'OUT_OF_STOCK') return 'red'
  const days = daysUntil(inv.expiryDate)
  if (days >= 0 && days < NEAR_EXPIRY_DAYS) return 'red-expiry'
  if (inv.availabilityStatus === 'LIMITED' || inv.quantity <= 5) return 'amber'
  return 'green'
}

export function PhInventory() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const inventoryQuery = usePharmacyInventory<{ items: InventoryItem[] }>(pharmacyId)
  const items = inventoryQuery.data?.items ?? []
  const loading = inventoryQuery.isLoading
  const error = inventoryQuery.error ? (inventoryQuery.error as Error).message : null
  const [search, setSearch] = React.useState('')
  const { isPro } = useUiMode()
  const [proStatus, setProStatus] = React.useState('all')
  const [proSort, setProSort] = React.useState<ProSort>('name')

  const [adjustOpen, setAdjustOpen] = React.useState(false)
  const [adjustTarget, setAdjustTarget] = React.useState<InventoryItem | null>(null)
  const [adjustQty, setAdjustQty] = React.useState(0)
  const [adjusting, setAdjusting] = React.useState(false)

  const load = React.useCallback(() => { void inventoryQuery.refetch() }, [inventoryQuery])

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:inventory-update', handler)
    return () => window.removeEventListener('swasth:inventory-update', handler)
  }, [load])

  const openAdjust = (inv: InventoryItem) => {
    setAdjustTarget(inv)
    setAdjustQty(inv.quantity)
    setAdjustOpen(true)
  }

  const submitAdjust = async () => {
    if (!adjustTarget) return
    setAdjusting(true)
    try {
      const delta = adjustQty - adjustTarget.quantity
      if (delta === 0) {
        toast(t('pro3.pharm.noQtyChange'))
        setAdjustOpen(false)
        return
      }
      await api.patch(`/pharmacies/${pharmacyId}/inventory`, {
        inventoryId: adjustTarget.id,
        delta,
      })
      toast.success(t('pro3.pharm.stockAdjusted', { delta: `${delta > 0 ? '+' : ''}${delta}` }))
      setAdjustOpen(false)
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setAdjusting(false)
    }
  }

  const filtered = applyProFilter(items, {
    query: search, status: isPro ? proStatus : 'all', sort: isPro ? proSort : 'name',
    text: (i) => `${i.medicine.name} ${i.medicine.genericName ?? ''} ${i.batchNumber ?? ''}`,
    statusOf: (i) => i.availabilityStatus, dateOf: (i) => i.expiryDate, nameOf: (i) => i.medicine.name,
  })

  const totalSkus = items.length
  const inStock = items.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK').length
  const lowStock = items.filter((i) => i.quantity <= 5 && i.availabilityStatus !== 'OUT_OF_STOCK').length
  const nearExpiry = items.filter((i) => {
    const d = daysUntil(i.expiryDate)
    return d >= 0 && d < NEAR_EXPIRY_DAYS
  }).length

  const stats = [
    { label: t('pro3.pharm.totalSkus'), value: totalSkus, tone: 'bg-sw-sage text-sw-forest' },
    { label: t('pro3.pharm.inStock'), value: inStock, tone: 'bg-sw-mint text-sw-forest' },
    { label: t('pro3.pharm.lowStock'), value: lowStock, tone: 'bg-sw-lime text-sw-forest' },
    { label: t('pro3.pharm.nearExpiry'), value: nearExpiry, tone: 'bg-destructive/10 text-destructive' },
  ]

  if (!pharmacyId) {
    return <EmptyState icon={Package} title={t('pro3.pharm.noPharmacyLinked')} message={t('pro3.pharm.contactAdminLink')} />
  }

  return (
    <div className={isPro ? 'pro-dense space-y-4 pb-6 text-sw-ink' : 'space-y-6 pb-6 text-sw-ink'}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <Eyebrow>{t('pro3.pharm.inventoryEyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('phdash.inventory')} <span className="text-sw-olive">{t('pro3.pharm.inventoryAccent')}</span>
          </h1>
          <p className="mt-2 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pro3.pharm.inventoryHint')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setView('ph-inventory-import')}>
            <UploadCloud className="h-4 w-4" />
            <span className="hidden sm:inline">{t('csvImport.title')}</span>
          </Button>
          <ArrowButton onClick={() => setView('ph-inventory-add')}>
            <PlusCircle className="h-5 w-5" aria-hidden />
            {t('phdash.addInventory')}
          </ArrowButton>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <Card key={i} className="overflow-hidden rounded-[1.75rem] border-sw-hairline bg-sw-card py-0 shadow-none">
            <CardContent className={`h-full p-5 ${s.tone}`}>
              <div className="text-base font-medium">{s.label}</div>
              <div className="text-[2rem] font-medium leading-[1.05] tabular-nums tracking-tight sm:text-4xl">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {isPro && <ProToolbar query={search} onQuery={setSearch} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(items, (i) => i.availabilityStatus)} sort={proSort} onSort={setProSort}
        count={filtered.length} total={items.length} placeholder={t('pro3.pharm.searchInventoryPro')} />}
      {isPro && <ProBarChart title={t('pro3.pharm.stockByAvailability')} data={countBy(items, (i) => i.availabilityStatus)} />}
      {/* Search (Simple mode) */}
      {!isPro && (<div className="relative">
        <Search className="absolute start-5 top-1/2 h-5 w-5 -translate-y-1/2 text-sw-olive" aria-hidden="true" />
        <Input
          placeholder={t('pro3.pharm.searchInventory')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-h-14 rounded-full bg-sw-card ps-12 text-base"
          aria-label={t('pro3.pharm.searchInventory')}
        />
      </div>)}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={search ? t('pro3.pharm.noMatchingInventory') : t('pro3.pharm.noInventoryYet')}
          message={search ? t('pro3.pharm.tryDifferentSearch') : t('pro3.pharm.addFirstInventory')}
          actionLabel={search ? t('pharmv2.clearSearch') : t('phdash.addInventory')}
          onAction={search ? () => setSearch('') : () => setView('ph-inventory-add')}
        />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {filtered.map((inv) => {
            const tone = rowTone(inv)
            return (
              <li
                key={inv.id}
                className={`rounded-[1.75rem] border bg-sw-card p-5 ${
                  tone === 'red' || tone === 'red-expiry' ? 'border-destructive/40' :
                  tone === 'amber' ? 'border-sw-lime' : 'border-sw-hairline'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                      <Pill className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                      <span className="truncate">{inv.medicine.name}</span>
                      {inv.medicine.prescriptionRequired && (
                        <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-0.5 text-[13px] font-semibold text-destructive">Rx</span>
                      )}
                    </div>
                    {inv.medicine.genericName && (
                      <div className="mt-0.5 text-[13px] text-sw-muted">{inv.medicine.genericName}</div>
                    )}
                  </div>
                  <div className="shrink-0 text-end">
                    <div className="text-4xl font-medium tabular-nums tracking-tight text-sw-forest">{inv.quantity}</div>
                    <div className="text-[13px] font-semibold text-sw-muted">{t('pro3.pharm.inStockUnit')}</div>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-sw-hairline pt-4 text-base">
                  <div>
                    <dt className="text-[13px] font-semibold text-sw-muted">{t('pro3.pharm.batch')}</dt>
                    <dd className="font-medium">{inv.batchNumber || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[13px] font-semibold text-sw-muted">{t('pro3.pharm.expiry')}</dt>
                    <dd className={`font-medium ${tone === 'red-expiry' ? 'text-destructive' : ''}`}>
                      {inv.expiryDate ? new Date(inv.expiryDate).toLocaleDateString() : '—'}
                      {inv.expiryDate && (
                        <span className="block text-[13px] text-sw-muted">{t('pro3.pharm.dayCount', { n: daysUntil(inv.expiryDate) })}</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[13px] font-semibold text-sw-muted">{t('pro3.pharm.mrp')}</dt>
                    <dd className="font-medium tabular-nums"><Currency amount={inv.mrp} /></dd>
                  </div>
                  <div>
                    <dt className="text-[13px] font-semibold text-sw-muted">{t('pro3.pharm.sellPrice')}</dt>
                    <dd className="font-medium tabular-nums"><Currency amount={inv.sellingPrice} /></dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-sw-hairline pt-4">
                  <div className="flex flex-col gap-1">
                    <AvailabilityPill status={inv.availabilityStatus} t={t} />
                    <Freshness updatedAt={inv.updatedAt} />
                  </div>
                  <Button size="sm" variant="outline" onClick={() => openAdjust(inv)}>
                    {t('pro3.pharm.adjustStock')}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {/* Adjust dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-sw-olive" />
              {t('phdash.adjustStock')}
            </DialogTitle>
            <DialogDescription>
              {adjustTarget?.medicine.name} • {t('pro3.pharm.currentStock', { n: adjustTarget?.quantity ?? 0 })}
            </DialogDescription>
          </DialogHeader>

          {adjustTarget && (
            <div className="space-y-3">
              <div className="flex items-start gap-3 rounded-[1.25rem] border border-sw-lime bg-sw-mint px-4 py-3 text-base text-sw-forest">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                <div>
                  {t('pro3.pharm.adjustHint')}
                  {adjustTarget.availabilityStatus === 'OUT_OF_STOCK' && (
                    <span className="mt-1 block font-semibold">{t('pro3.pharm.restockNote')}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adj-qty" className="text-base font-semibold text-sw-forest">{t('pro3.pharm.newQuantity')}</Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t('pro3.pharm.decrease')}
                    onClick={() => setAdjustQty((q) => Math.max(0, q - 1))}
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <Input
                    id="adj-qty"
                    type="number"
                    min={0}
                    value={adjustQty}
                    onChange={(e) => setAdjustQty(Math.max(0, parseInt(e.target.value) || 0))}
                    className="min-h-14 rounded-full text-center text-2xl font-medium tabular-nums"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t('pro3.pharm.increase')}
                    onClick={() => setAdjustQty((q) => q + 1)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-base text-sw-muted">
                  {t('pro3.pharm.deltaLabel')} <span className={`font-semibold tabular-nums ${adjustQty - adjustTarget.quantity >= 0 ? 'text-sw-forest' : 'text-destructive'}`}>
                    {adjustQty - adjustTarget.quantity >= 0 ? '+' : ''}{adjustQty - adjustTarget.quantity}
                  </span>
                </p>
              </div>

              {adjustTarget.expiryDate && daysUntil(adjustTarget.expiryDate) < NEAR_EXPIRY_DAYS && (
                <div className="text-[13px] text-destructive flex items-center gap-1.5">
                  <CalendarClock className="h-4 w-4" />
                  {t('pro3.pharm.expiresSellFirst', { n: daysUntil(adjustTarget.expiryDate) })}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustOpen(false)} disabled={adjusting}>
              {t('common.cancel')}
            </Button>
            <Button onClick={submitAdjust} disabled={adjusting}>
              {adjusting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckSmall />}
              {t('pro3.pharm.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CheckSmall() {
  return <span className="font-bold leading-none">✓</span>
}
