'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { usePharmacyInventory } from '@/lib/query/hooks'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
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
        toast('No change in quantity')
        setAdjustOpen(false)
        return
      }
      await api.patch(`/pharmacies/${pharmacyId}/inventory`, {
        inventoryId: adjustTarget.id,
        delta,
      })
      toast.success(`Stock adjusted by ${delta > 0 ? '+' : ''}${delta}`)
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
    { label: 'Total SKUs', value: totalSkus, tone: 'bg-muted text-foreground' },
    { label: 'In stock', value: inStock, tone: 'bg-secondary text-success' },
    { label: 'Low stock', value: lowStock, tone: 'bg-secondary text-warning' },
    { label: 'Near expiry', value: nearExpiry, tone: 'bg-destructive/10 text-destructive' },
  ]

  if (!pharmacyId) {
    return <EmptyState icon={Package} title="No pharmacy linked" message="Contact an admin to link your pharmacy." />
  }

  return (
    <div className={isPro ? 'pro-dense space-y-3 pb-4' : 'space-y-4 pb-4'}>
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Package className="h-5 w-5 text-primary" />
            {t('phdash.inventory')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your stock with batch & expiry tracking. Stay compliant — don't sell expired medicine.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <Button variant="outline" size="sm" onClick={() => setView('ph-inventory-import')}>
            <UploadCloud className="h-4 w-4" />
            <span className="hidden sm:inline">{t('csvImport.title')}</span>
          </Button>
          <Button size="sm" onClick={() => setView('ph-inventory-add')}>
            <PlusCircle className="h-4 w-4" />
            {t('phdash.addInventory')}
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <Card key={i}>
            <CardContent className={`p-4 ${s.tone} rounded-lg`}>
              <div className="text-xs opacity-80">{s.label}</div>
              <div className="text-2xl font-semibold tabular-nums">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {isPro && <ProToolbar query={search} onQuery={setSearch} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(items, (i) => i.availabilityStatus)} sort={proSort} onSort={setProSort}
        count={filtered.length} total={items.length} placeholder="Search medicine / generic / batch…  ( / )" />}
      {isPro && <ProBarChart title="Stock by availability" data={countBy(items, (i) => i.availabilityStatus)} />}
      {/* Search (Simple mode) */}
      {!isPro && (<div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input
          placeholder="Search medicine, generic, batch…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
          aria-label="Search inventory"
        />
      </div>)}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title={search ? 'No matching inventory' : 'No inventory yet'}
          message={search ? 'Try a different search term.' : 'Add your first inventory item to start receiving orders.'}
          actionLabel={search ? undefined : t('phdash.addInventory')}
          onAction={search ? undefined : () => setView('ph-inventory-add')}
        />
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Medicine</TableHead>
                    <TableHead>Batch</TableHead>
                    <TableHead>Expiry</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">MRP</TableHead>
                    <TableHead className="text-right">Sell</TableHead>
                    <TableHead>Availability</TableHead>
                    <TableHead>Updated</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((inv) => {
                    const tone = rowTone(inv)
                    return (
                      <TableRow
                        key={inv.id}
                        className={
                          tone === 'red' ? 'bg-destructive/10' :
                          tone === 'red-expiry' ? 'bg-destructive/10' :
                          tone === 'amber' ? 'bg-secondary' :
                          tone === 'green' ? 'bg-secondary' : ''
                        }
                      >
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-1.5">
                            <Pill className="h-3 w-3 text-muted-foreground" />
                            <span className="truncate">{inv.medicine.name}</span>
                            {inv.medicine.prescriptionRequired && (
                              <span className="text-[13px] text-destructive bg-destructive/10 border border-destructive/40 rounded px-1">Rx</span>
                            )}
                          </div>
                          {inv.medicine.genericName && (
                            <div className="text-[13px] text-muted-foreground">{inv.medicine.genericName}</div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">{inv.batchNumber || '—'}</TableCell>
                        <TableCell className="text-xs">
                          {inv.expiryDate ? (
                            <span className={tone === 'red-expiry' ? 'text-destructive font-medium' : ''}>
                              {new Date(inv.expiryDate).toLocaleDateString()}
                              <span className="block text-[13px] text-muted-foreground">
                                {daysUntil(inv.expiryDate)} day{daysUntil(inv.expiryDate) !== 1 ? 's' : ''}
                              </span>
                            </span>
                          ) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-medium">{inv.quantity}</TableCell>
                        <TableCell className="text-right"><Currency amount={inv.mrp} /></TableCell>
                        <TableCell className="text-right"><Currency amount={inv.sellingPrice} /></TableCell>
                        <TableCell><AvailabilityPill status={inv.availabilityStatus} t={t} /></TableCell>
                        <TableCell><Freshness updatedAt={inv.updatedAt} /></TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="outline" onClick={() => openAdjust(inv)}>
                            Adjust
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {filtered.map((inv) => {
              const tone = rowTone(inv)
              return (
                <Card
                  key={inv.id}
                  className={
                    tone === 'red' ? 'border-destructive/40' :
                    tone === 'red-expiry' ? 'border-destructive/40' :
                    tone === 'amber' ? 'border-border' :
                    tone === 'green' ? 'border-border' : ''
                  }
                >
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium truncate flex items-center gap-1.5">
                          <Pill className="h-3.5 w-3.5 text-muted-foreground" />
                          {inv.medicine.name}
                          {inv.medicine.prescriptionRequired && (
                            <span className="text-[13px] text-destructive bg-destructive/10 border border-destructive/40 rounded px-1">Rx</span>
                          )}
                        </div>
                        {inv.medicine.genericName && (
                          <div className="text-[13px] text-muted-foreground">{inv.medicine.genericName}</div>
                        )}
                      </div>
                      <AvailabilityPill status={inv.availabilityStatus} t={t} />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      <div>
                        <span className="text-muted-foreground">Batch: </span>
                        <span className="font-medium">{inv.batchNumber || '—'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Expiry: </span>
                        <span className={`font-medium ${tone === 'red-expiry' ? 'text-destructive' : ''}`}>
                          {inv.expiryDate ? new Date(inv.expiryDate).toLocaleDateString() : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Qty: </span>
                        <span className="font-medium tabular-nums">{inv.quantity}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">MRP: </span>
                        <span className="font-medium"><Currency amount={inv.mrp} /></span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Sell: </span>
                        <span className="font-medium"><Currency amount={inv.sellingPrice} /></span>
                      </div>
                      <div><Freshness updatedAt={inv.updatedAt} /></div>
                    </div>
                    <div className="flex justify-end pt-1 border-t border-border/40">
                      <Button size="sm" variant="outline" onClick={() => openAdjust(inv)}>
                        Adjust stock
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </>
      )}

      {/* Adjust dialog */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              {t('phdash.adjustStock')}
            </DialogTitle>
            <DialogDescription>
              {adjustTarget?.medicine.name} • Current stock: {adjustTarget?.quantity}
            </DialogDescription>
          </DialogHeader>

          {adjustTarget && (
            <div className="space-y-3">
              <div className="rounded-md bg-secondary border border-border px-3 py-2 text-xs text-warning flex items-start gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div>
                  Enter the new quantity. We&apos;ll compute the delta automatically.
                  {adjustTarget.availabilityStatus === 'OUT_OF_STOCK' && (
                    <span className="block mt-1 font-medium">Currently out of stock — restock will mark it available.</span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adj-qty">New quantity</Label>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease"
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
                    className="text-center tabular-nums"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase"
                    onClick={() => setAdjustQty((q) => q + 1)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <p className="text-[13px] text-muted-foreground">
                  Delta: <span className={adjustQty - adjustTarget.quantity >= 0 ? 'text-success' : 'text-destructive'}>
                    {adjustQty - adjustTarget.quantity >= 0 ? '+' : ''}{adjustQty - adjustTarget.quantity}
                  </span>
                </p>
              </div>

              {adjustTarget.expiryDate && daysUntil(adjustTarget.expiryDate) < NEAR_EXPIRY_DAYS && (
                <div className="text-xs text-destructive flex items-center gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5" />
                  Expires in {daysUntil(adjustTarget.expiryDate)} day{daysUntil(adjustTarget.expiryDate) !== 1 ? 's' : ''} — sell first.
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
              Save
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
