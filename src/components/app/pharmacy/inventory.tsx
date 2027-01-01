'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { usePharmacyInventory } from '@/lib/query/hooks'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Package, RefreshCw, Plus, Minus, AlertTriangle, Search, Pill, PlusCircle, MoreHorizontal,
  Loader2, CalendarClock, UploadCloud, Check, Camera,
} from 'lucide-react'
import {
  ErrorState, AvailabilityPill, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { ListToolbar } from '@/components/app/common/list-tools'
import { applyListFilter, type ListSort } from '@/lib/list-tools'
import {
  EmptyArt, PanelHead, ProgressRing, SectionCard, Segmented, SkeletonRows,
  StockBar, fmtDate, rise,
} from './ui'
import { ArrowButton } from '@/components/design/arrow-button'
import { friendlyError } from '@/lib/friendly-error'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { useInFlightGuard } from './pharmacy-utils'


interface Medicine {
  id: string
  name: string
  genericName: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  prescriptionRequired: boolean
  imageUrl?: string | null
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
  const days = daysUntil(inv.expiryDate)
  if (days < 0) return 'red-expiry'
  if (inv.availabilityStatus === 'OUT_OF_STOCK' || inv.quantity === 0) return 'red'
  if (days < NEAR_EXPIRY_DAYS) return 'red-expiry'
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
  const error = inventoryQuery.error ? friendlyError(inventoryQuery.error) : null
  const [search, setSearch] = React.useState('')
  const [stockFilter, setStockFilter] = React.useState<'all' | 'low' | 'expiry' | 'expired' | 'out'>('all')
  const [listSort, setListSort] = React.useState<ListSort>('name')
  const [visible, setVisible] = React.useState(24)
  React.useEffect(() => { setVisible(24) }, [search, stockFilter, listSort])

  const [adjustOpen, setAdjustOpen] = React.useState(false)
  const [adjustTarget, setAdjustTarget] = React.useState<InventoryItem | null>(null)
  const [adjustQty, setAdjustQty] = React.useState(0)
  const [adjusting, setAdjusting] = React.useState(false)
  const guard = useInFlightGuard()
  const [photoUploadingId, setPhotoUploadingId] = React.useState<string | null>(null)
  const photoInputRef = React.useRef<HTMLInputElement>(null)
  const photoTargetRef = React.useRef<InventoryItem | null>(null)
  const openPhotoPicker = (inv: InventoryItem) => { photoTargetRef.current = inv; photoInputRef.current?.click() }
  const onPhotoChosen = async (file: File | undefined) => {
    const target = photoTargetRef.current
    if (!file || !target) return
    if (!guard.acquire('medicine-photo')) return
    setPhotoUploadingId(target.medicineId)
    try {
      const form = new FormData(); form.append('file', file)
      const res = await fetch(`/api/v1/medicines/${target.medicineId}/image`, { method: 'POST', body: form, credentials: 'include' })
      if (!res.ok) { const j = await res.json().catch(() => null); throw new Error(j?.error?.message || j?.message || t('upload.failed')) }
      toast.success(t('pro3.pharm.photoUploaded')); load()
    } catch (e: any) { toast.error(friendlyError(e)) }
    finally { setPhotoUploadingId(null); guard.release('medicine-photo'); if (photoInputRef.current) photoInputRef.current.value = '' }
  }
  const [adjustReason, setAdjustReason] = React.useState('')
  const [adjustError, setAdjustError] = React.useState<string | null>(null)

  const load = React.useCallback(() => { void inventoryQuery.refetch() }, [inventoryQuery])

  React.useEffect(() => {
    const handler = () => load()
    window.addEventListener('swasth:inventory-update', handler)
    return () => window.removeEventListener('swasth:inventory-update', handler)
  }, [load])

  const openAdjust = (inv: InventoryItem) => {
    setAdjustTarget(inv)
    setAdjustQty(inv.quantity)
    setAdjustReason('')
    setAdjustError(null)
    setAdjustOpen(true)
  }

  const submitAdjust = async () => {
    if (!adjustTarget) return
    if (!guard.acquire('stock-adjust')) return
    setAdjusting(true)
    try {
      const delta = adjustQty - adjustTarget.quantity
      if (delta === 0) {
        toast(t('pro3.pharm.noQtyChange'))
        setAdjustOpen(false)
        return
      }
      if (!adjustReason.trim()) { setAdjustError(t('fix3.adjustReasonRequired')); return }
      await api.patch(`/pharmacies/${pharmacyId}/inventory`, {
        inventoryId: adjustTarget.id,
        delta,
        reason: adjustReason.trim(),
      })
      toast.success(t('pro3.pharm.stockAdjusted', { delta: `${delta > 0 ? '+' : ''}${delta}` }))
      setAdjustOpen(false)
      load()
    } catch (e: any) {
      toast.error(friendlyError(e))
    } finally {
      setAdjusting(false); guard.release('stock-adjust')
    }
  }

  const searched = applyListFilter(items, {
    query: search, status: 'all', sort: listSort,
    text: (i) => `${i.medicine?.name ?? ''} ${i.medicine?.genericName ?? ''} ${i.batchNumber ?? ''}`,
    statusOf: (i) => i.availabilityStatus, dateOf: (i) => i.expiryDate, nameOf: (i) => i.medicine?.name ?? '',
  })

  const expiredCount = items.filter((i) => daysUntil(i.expiryDate) < 0).length
  const filtered = searched.filter((i) => {
    if (stockFilter === 'low') return i.quantity <= 5 && i.availabilityStatus !== 'OUT_OF_STOCK'
    if (stockFilter === 'out') return i.availabilityStatus === 'OUT_OF_STOCK' || i.quantity === 0
    if (stockFilter === 'expired') return daysUntil(i.expiryDate) < 0
    if (stockFilter === 'expiry') {
      const d = daysUntil(i.expiryDate)
      return d >= 0 && d < NEAR_EXPIRY_DAYS
    }
    return true
  })

  const totalSkus = items.length
  const inStock = items.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK' && i.quantity > 0).length
  const healthy = items.filter((i) => i.availabilityStatus !== 'OUT_OF_STOCK' && i.quantity > 5 && daysUntil(i.expiryDate) >= NEAR_EXPIRY_DAYS).length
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
    return <EmptyArt kind="stock" title={t('pro3.pharm.noPharmacyLinked')} sub={t('pro3.pharm.contactAdminLink')} />
  }

  return (
    <div className="ph-sec dense-stack min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <PanelHead
        eyebrow={t('pro3.pharm.inventoryEyebrow')}
        title={t('phdash.inventory')}
        accent={t('pro3.pharm.inventoryAccent')}
        sub={t('pro3.pharm.inventoryHint')}
        actions={
          <>
            <Button className="rounded-full" variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading || inventoryQuery.isFetching} aria-busy={loading || inventoryQuery.isFetching || undefined}>
              <RefreshCw className={loading || inventoryQuery.isFetching ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => setView('ph-inventory-import')} aria-label={t('csvImport.title')}>
              <UploadCloud className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">{t('csvImport.title')}</span>
            </Button>
            <ArrowButton onClick={() => setView('ph-inventory-add')}>
              <PlusCircle className="h-5 w-5" aria-hidden />
              {t('phdash.addInventory')}
            </ArrowButton>
          </>
        }
      />

      <SectionCard title={t('pharmv6.dash.stockHealth')} eyebrow={t('phdash.inventory')}>
        <div className="flex flex-wrap items-center gap-4">
          <ProgressRing
            value={totalSkus > 0 ? Math.round((healthy / totalSkus) * 100) : 0}
            size={72}
            label={`${totalSkus > 0 ? Math.round((healthy / totalSkus) * 100) : 0}%`}
          />
          <div className="min-w-0 flex-1 basis-full space-y-3 min-[600px]:basis-auto">
            <dl className="grid grid-cols-2 gap-3 text-base sm:grid-cols-4">
              {stats.map((st) => (
                <div key={st.label} className="min-w-0">
                  <dt className="break-words text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{st.label}</dt>
                  <dd className="text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] text-sw-forest">{st.value}</dd>
                </div>
              ))}
            </dl>
            <Segmented
              className="ph-tabs"
              value={stockFilter}
              onChange={(v) => setStockFilter(v as typeof stockFilter)}
              options={[
                { value: 'all', label: t('pro3.pharm.filterAll'), badge: totalSkus },
                { value: 'low', label: t('phdash.lowStock'), badge: lowStock },
                { value: 'expiry', label: t('phdash.nearExpiry'), badge: nearExpiry },
                { value: 'expired', label: t('fix3.expired'), badge: expiredCount },
                { value: 'out', label: t('pharmv6.inventory.outOfStock'), badge: items.filter((i) => i.availabilityStatus === 'OUT_OF_STOCK' || i.quantity === 0).length },
              ]}
            />
          </div>
        </div>
      </SectionCard>

      {/* Segmented in Stock health is the stock filter; no second Status select. */}
      <div className="ph-toolbar">
      <ListToolbar query={search} onQuery={setSearch} sort={listSort} onSort={setListSort}
        count={filtered.length} total={items.length} placeholder={t('pro3.pharm.searchInventoryPro')} />
      </div>

      {loading ? (
        <SkeletonRows label={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind="stock"
          title={search || stockFilter !== 'all' ? t('pro3.pharm.noMatchingInventory') : t('pro3.pharm.noInventoryYet')}
          sub={search || stockFilter !== 'all' ? t('pro3.pharm.tryDifferentSearch') : t('pro3.pharm.addFirstInventory')}
          action={
            search || stockFilter !== 'all' ? (
              <Button className="rounded-full" variant="outline" onClick={() => { setSearch(''); setStockFilter('all') }}>{t('pharmv2.clearSearch')}</Button>
            ) : (
              <ArrowButton onClick={() => setView('ph-inventory-add')}>{t('phdash.addInventory')}</ArrowButton>
            )
          }
        />
      ) : (
<div className="space-y-4">
        <div className="ph-listhead" aria-live="polite">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-sw-forest" />
          <span className="ph-listhead-title text-sw-forest">{t('phdash.inventory')}</span>
          <span className="ph-listhead-count bg-sw-mint text-sw-forest">{filtered.length}</span>
          
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.slice(0, visible).map((inv, idx) => {
            const tone = rowTone(inv)
            return (
              <li
                key={inv.id}
                style={rise(idx).style}
                className={`ph-rowcard motion-safe:animate-slide-up-fade rounded-[20px] border bg-sw-card p-5 ${
                  tone === 'red' || tone === 'red-expiry' ? 'border-destructive/40' :
                  tone === 'amber' ? 'border-sw-lime' : 'border-sw-hairline'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  {inv.medicine.imageUrl ? (
                    <MedicineImage name={inv.medicine.name} imageUrl={inv.medicine.imageUrl} size="md" className="!size-16 !rounded-[20px]" />
                  ) : (
                    <span aria-hidden className={`flex size-16 shrink-0 items-center justify-center rounded-[20px] ${tone === 'red' || tone === 'red-expiry' ? 'bg-destructive/10 text-destructive' : tone === 'amber' ? 'bg-warning/15 text-warning' : 'bg-sw-mint text-sw-forest'}`}>
                      <Pill className="h-7 w-7" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-lg font-semibold text-sw-forest">
                      <span className="min-w-0 break-words">{inv.medicine?.name ?? '—'}</span>
                      {inv.medicine.prescriptionRequired && (
                        <span className="ph-tag border border-destructive/40 bg-destructive/10 text-destructive">Rx</span>
                      )}
                    </div>
                    {inv.medicine.genericName && (
                      <div className="mt-0.5 text-sm text-sw-muted">{inv.medicine.genericName}</div>
                    )}
                  </div>
                  <div className="shrink-0 text-end">
                    <button type="button" className="ph-menu-btn" onClick={() => openAdjust(inv)} aria-label={`${t('pro3.pharm.adjustStock')} ${inv.medicine?.name ?? '—'}`}>
                      <MoreHorizontal className="h-4 w-4" aria-hidden />
                    </button>
                    <div className={`text-[28px] font-bold leading-[1.15] tabular-nums tracking-[-0.02em] ${tone === 'red' ? 'text-destructive' : 'text-sw-forest'}`}>{inv.quantity}</div>
                    <div className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.inStockUnit')}</div>
                  </div>
                </div>
                <div className="mt-4">
                  <StockBar quantity={inv.quantity} label={t('pro3.pharm.leftCount', { n: inv.quantity })} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-sw-hairline pt-4 text-base">
                  <div>
                    <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.batch')}</dt>
                    <dd className="font-bold">{inv.batchNumber || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.expiry')}</dt>
                    <dd className={`font-medium ${tone === 'red-expiry' ? 'text-destructive' : ''}`}>
                      {inv.expiryDate ? fmtDate(inv.expiryDate) : '—'}
                      {inv.expiryDate && (
                        <span className="block text-sm text-sw-muted">
                          {daysUntil(inv.expiryDate) < 0
                            ? t('fix3.expiredDaysAgo', { n: Math.abs(daysUntil(inv.expiryDate)) })
                            : t('pro3.pharm.dayCount', { n: daysUntil(inv.expiryDate) })}
                        </span>
                      )}
                      {(() => {
                        const sameMed = items.filter((x) => x.medicineId === inv.medicineId && x.quantity > 0)
                        const earliest = sameMed.length > 1 && sameMed.every((x) => daysUntil(inv.expiryDate) <= daysUntil(x.expiryDate))
                        return earliest ? (
                          <span className="mt-1 inline-block rounded-full bg-sw-lime px-2.5 py-0.5 text-sm font-bold text-sw-forest">{t('fix3.fefoFirst')}</span>
                        ) : null
                      })()}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.mrp')}</dt>
                    <dd className="font-bold tabular-nums"><Currency amount={inv.mrp} /></dd>
                  </div>
                  <div>
                    <dt className="text-sm font-bold uppercase tracking-[0.08em] text-sw-muted">{t('pro3.pharm.sellPrice')}</dt>
                    <dd className="font-bold tabular-nums"><Currency amount={inv.sellingPrice} /></dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-sw-hairline pt-4">
                  <div className="flex flex-col gap-1">
                    <AvailabilityPill status={inv.availabilityStatus} t={t} />
                    <Freshness updatedAt={inv.updatedAt} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => openPhotoPicker(inv)} disabled={photoUploadingId === inv.medicineId} aria-busy={photoUploadingId === inv.medicineId || undefined} title={t('pro3.pharm.photoHint')}>
                      {photoUploadingId === inv.medicineId ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}
                      {inv.medicine.imageUrl ? t('pro3.pharm.changePhoto') : t('pro3.pharm.addPhoto')}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openAdjust(inv)}>
                      {t('pro3.pharm.adjustStock')}
                    </Button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        {visible < filtered.length && (
          <div className="flex flex-col items-center gap-2 pt-2">
            <p className="text-sm font-semibold tabular-nums text-sw-muted">{t('pub.dir.showing', { shown: visible, total: filtered.length })}</p>
            <Button variant="outline" className="rounded-full min-h-12 px-6 font-bold" onClick={() => setVisible((v) => v + 24)}>{t('pub.dir.loadMore')}</Button>
          </div>
        )}
        </div>
      )}
      {!loading && !error && items.length > 0 && (
        <ArrowButton className="w-full justify-between font-bold sm:w-auto" onClick={() => setView('ph-forecast')}>
          {t('pharmv2.reorderList')}
        </ArrowButton>
      )}

      <input ref={photoInputRef} type="file" accept="image/png,image/jpeg,image/webp" capture="environment" className="hidden" aria-label={t('pro3.pharm.medicinePhoto')} onChange={(e) => void onPhotoChosen(e.target.files?.[0])} />
      {/* Adjust dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog sm:max-w-md">
          <LocalizedDialogClose />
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
              <div className="flex items-start gap-3 rounded-[20px] border border-sw-lime bg-sw-mint px-4 py-3 text-base text-sw-forest">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
                <div>
                  {t('pro3.pharm.adjustHint')}
                  {adjustTarget.availabilityStatus === 'OUT_OF_STOCK' && (
                    <span className="mt-1 block font-semibold">{t('pro3.pharm.restockNote')}</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adj-qty" className="text-base font-bold text-sw-forest">{t('pro3.pharm.newQuantity')}</Label>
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
                    className="min-h-14 rounded-full text-center text-xl font-bold tabular-nums"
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

              <div className="space-y-1.5">
                <Label htmlFor="adj-reason" className="text-base font-bold text-sw-forest">{t('fix3.adjustReason')} *</Label>
                <Input id="adj-reason" value={adjustReason} onChange={(e) => { setAdjustReason(e.target.value); setAdjustError(null) }} className="min-h-14 rounded-full px-5 text-base" />
                {adjustError && <p role="alert" className="text-base font-bold text-destructive">{adjustError}</p>}
              </div>

              {adjustTarget.expiryDate && daysUntil(adjustTarget.expiryDate) < NEAR_EXPIRY_DAYS && (
                <div className="text-sm text-destructive flex items-center gap-1.5">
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
              {adjusting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
              {t('pro3.pharm.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
