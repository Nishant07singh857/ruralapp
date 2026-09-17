'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Store, MapPin, Star, Clock, ShieldCheck, Loader2, Package, AlertTriangle,
  PlusCircle,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, AvailabilityPill, Currency, Freshness,
} from '@/components/app/common/states'
import { StarDisplay, StarPicker } from './reviews'
import { toast } from 'sonner'

interface Pharmacy {
  id: string
  name: string
  address: string
  city: string | null
  distanceKm: number | null
  rating: number
  operatingHours: string | null
  verificationStatus: string
  pincode: string | null
  state: string | null
  serviceRadiusKm: number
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
    strength: string | null
    form: string | null
    packSize: string | null
    prescriptionRequired: boolean
  }
}

interface PharmacyReview {
  id: string
  rating: number
  title: string | null
  comment: string | null
  targetType: string
  targetId: string
  createdAt: string
}

interface PharmacyDetail extends Pharmacy {
  inventory?: InventoryItem[]
  summary?: {
    totalSkus: number
    inStock: number
    lowStock: number
    nearExpiry: number
  }
}

// ---------------- Reviews tab inside pharmacy dialog ----------------
function PharmacyReviewsTab({ pharmacyId, pharmacyName }: { pharmacyId: string; pharmacyName: string }) {
  const t = useT()
  const [reviews, setReviews] = React.useState<PharmacyReview[]>([])
  const [avg, setAvg] = React.useState<number | null>(null)
  const [count, setCount] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [writeOpen, setWriteOpen] = React.useState(false)
  const [rating, setRating] = React.useState(5)
  const [title, setTitle] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: PharmacyReview[]; avgRating: number | null; ratingCount: number }>(
        `/reviews?targetType=PHARMACY&targetId=${encodeURIComponent(pharmacyId)}`
      )
      setReviews(data.items || [])
      setAvg(data.avgRating ?? null)
      setCount(data.ratingCount || 0)
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [pharmacyId])

  React.useEffect(() => { load() }, [load])

  const submit = async () => {
    setSubmitting(true)
    try {
      await api.post('/reviews', {
        targetType: 'PHARMACY',
        targetId: pharmacyId,
        rating,
        title: title || undefined,
        comment: comment || undefined,
      })
      toast.success(t('review.created'))
      setWriteOpen(false)
      setTitle('')
      setComment('')
      setRating(5)
      await load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-2 py-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-md" />
        ))}
      </div>
    )
  }
  if (error) {
    return <ErrorState message={error} onRetry={load} />
  }

  return (
    <div className="space-y-3">
      {/* Summary + write */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-3">
          <StarDisplay value={avg || 0} size={18} />
          <div className="text-sm">
            <span className="font-semibold">{avg ? avg.toFixed(1) : '—'}</span>
            <span className="text-muted-foreground"> ({count} review{count !== 1 ? 's' : ''})</span>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={() => setWriteOpen(true)}>
          <PlusCircle className="h-4 w-4" />
          {t('review.write')}
        </Button>
      </div>

      {reviews.length === 0 ? (
        <EmptyState icon={Star} title={t('review.noReviews')} message={`Be the first to review ${pharmacyName}.`} />
      ) : (
        <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
          {reviews.map((r) => (
            <div key={r.id} className="rounded-lg border border-border/60 p-3 space-y-1">
              <div className="flex items-center gap-2">
                <StarDisplay value={r.rating} />
                {r.title && <span className="font-medium text-sm">{r.title}</span>}
              </div>
              {r.comment && <p className="text-sm text-muted-foreground whitespace-pre-wrap">{r.comment}</p>}
              <Freshness updatedAt={r.createdAt} />
            </div>
          ))}
        </div>
      )}

      {/* Write dialog */}
      <Dialog open={writeOpen} onOpenChange={setWriteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Star className="h-5 w-5 text-amber-500" />
              {t('review.write')}
            </DialogTitle>
            <DialogDescription>{pharmacyName}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>{t('review.rating')}</Label>
              <StarPicker value={rating} onChange={setRating} />
            </div>
            <div className="space-y-1.5">
              <Label>{t('review.titleField')}</Label>
              <input
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('review.titleField')}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{t('review.comment')}</Label>
              <Textarea
                rows={4}
                maxLength={2000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('review.comment')}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setWriteOpen(false)}>{t('common.cancel')}</Button>
            <Button onClick={submit} disabled={submitting}>
              {submitting ? t('common.loading') : t('review.submit')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function PharmaciesView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)
  const [pharmacies, setPharmacies] = React.useState<Pharmacy[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [selected, setSelected] = React.useState<PharmacyDetail | null>(null)
  const [open, setOpen] = React.useState(false)
  const [loadingDetail, setLoadingDetail] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Pharmacy[] }>('/pharmacies?verifiedOnly=true')
      setPharmacies(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openPharmacy = async (p: Pharmacy) => {
    setOpen(true)
    setLoadingDetail(true)
    setSelected(null)
    try {
      const data = await api.get<{ pharmacy: Pharmacy; inventory: InventoryItem[]; summary: any }>(`/pharmacies/${p.id}`)
      setSelected({ ...data.pharmacy, inventory: data.inventory, summary: data.summary })
    } catch (e: any) {
      toast.error(e.message)
      setOpen(false)
    } finally {
      setLoadingDetail(false)
    }
  }

  const handleAddFromInventory = (inv: InventoryItem) => {
    addToCart({
      pharmacyId: selected?.id || '',
      pharmacyName: selected?.name || '',
      medicineId: inv.medicine.id,
      medicineName: inv.medicine.name,
      quantity: 1,
      price: inv.sellingPrice,
      mrp: inv.mrp,
      prescriptionRequired: inv.medicine.prescriptionRequired,
    })
    toast.success(`${inv.medicine.name} added to cart`)
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="space-y-4 pb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-semibold">{t('ph.title')}</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Verified pharmacies in your area. Tap a card to see live inventory.
        </p>
      </div>

      {pharmacies.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No verified pharmacies nearby"
          message="Try increasing your search radius, or check back later."
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {pharmacies.map((p) => (
            <Card
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => openPharmacy(p)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openPharmacy(p)}
              className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Store className="h-5 w-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{p.name}</div>
                    <div className="flex items-center gap-1 text-[11px] text-emerald-700">
                      <ShieldCheck className="h-3 w-3" />
                      {t('ph.approved')}
                    </div>
                  </div>
                  {p.distanceKm != null && (
                    <Badge variant="outline" className="text-[11px] tabular-nums">
                      {p.distanceKm} km
                    </Badge>
                  )}
                </div>

                <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{p.address}{p.city ? `, ${p.city}` : ''}</span>
                </div>

                <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                  <span className="inline-flex items-center gap-1 text-amber-600">
                    <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                    <span className="font-medium">{p.rating.toFixed(1)}</span>
                  </span>
                  {p.operatingHours && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Clock className="h-3 w-3" /> {p.operatingHours}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Pharmacy inventory dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Store className="h-5 w-5 text-primary" />
              {selected?.name || 'Pharmacy'}
            </DialogTitle>
            <DialogDescription>
              {selected ? (
                <span className="flex items-center gap-1.5 text-xs">
                  <MapPin className="h-3.5 w-3.5" />
                  {selected.address}{selected.city ? `, ${selected.city}` : ''}
                </span>
              ) : (
                'Loading pharmacy…'
              )}
            </DialogDescription>
          </DialogHeader>

          {loadingDetail ? (
            <div className="space-y-2 py-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full rounded-md" />
              ))}
            </div>
          ) : selected ? (
            <Tabs defaultValue="inventory" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="inventory">{t('ph.inventory')}</TabsTrigger>
                <TabsTrigger value="reviews" className="gap-1.5">
                  <Star className="h-3.5 w-3.5" />
                  {t('review.reviewsTab')}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="inventory" className="space-y-3 mt-3">
                {/* Summary */}
                {selected.summary && (
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-md bg-muted/40 p-2">
                      <div className="text-base font-semibold">{selected.summary.totalSkus}</div>
                      <div className="text-[10px] text-muted-foreground">SKUs</div>
                    </div>
                    <div className="rounded-md bg-emerald-50 text-emerald-700 p-2">
                      <div className="text-base font-semibold">{selected.summary.inStock}</div>
                      <div className="text-[10px]">In stock</div>
                    </div>
                    <div className="rounded-md bg-amber-50 text-amber-700 p-2">
                      <div className="text-base font-semibold">{selected.summary.lowStock}</div>
                      <div className="text-[10px]">Low stock</div>
                    </div>
                    <div className="rounded-md bg-rose-50 text-rose-700 p-2">
                      <div className="text-base font-semibold">{selected.summary.nearExpiry}</div>
                      <div className="text-[10px]">Near expiry</div>
                    </div>
                  </div>
                )}

                {/* Inventory */}
                <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                  {(selected.inventory || []).length === 0 ? (
                    <EmptyState icon={Package} title="No inventory listed" />
                  ) : (
                    (selected.inventory || []).map((inv) => (
                      <div
                        key={inv.id}
                        className="rounded-lg border border-border/60 p-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3"
                      >
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="font-medium text-sm truncate">{inv.medicine.name}</div>
                            {inv.medicine.prescriptionRequired && (
                              <Badge variant="outline" className="text-[10px] text-rose-700 bg-rose-50 border-rose-200 px-1 py-0">Rx</Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex flex-wrap gap-x-2">
                            {inv.medicine.genericName && <span>{inv.medicine.genericName}</span>}
                            {inv.medicine.strength && <span>• {inv.medicine.strength}</span>}
                            {inv.batchNumber && <span>• Batch: {inv.batchNumber}</span>}
                            {inv.expiryDate && (
                              <span className="inline-flex items-center gap-0.5">
                                • Exp: {new Date(inv.expiryDate).toLocaleDateString()}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                            <AvailabilityPill status={inv.availabilityStatus} t={t} />
                            <span>Qty: {inv.quantity}</span>
                            <span className="font-medium text-foreground"><Currency amount={inv.sellingPrice} /></span>
                            <Freshness updatedAt={inv.updatedAt} />
                          </div>
                        </div>
                        <Button
                          size="sm"
                          className="sm:w-auto"
                          disabled={inv.availabilityStatus === 'OUT_OF_STOCK'}
                          onClick={() => handleAddFromInventory(inv)}
                        >
                          Add to cart
                        </Button>
                      </div>
                    ))
                  )}
                </div>

                {selected.summary && selected.summary.nearExpiry > 0 && (
                  <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>
                      {selected.summary.nearExpiry} item{selected.summary.nearExpiry > 1 ? 's' : ''} near expiry. Always check the physical pack before consuming.
                    </span>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="reviews" className="mt-3">
                <PharmacyReviewsTab pharmacyId={selected.id} pharmacyName={selected.name} />
              </TabsContent>
            </Tabs>
          ) : (
            <EmptyState icon={Store} title="Pharmacy not found" />
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setOpen(false)}>{t('common.close')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
