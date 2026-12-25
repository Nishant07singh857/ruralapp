'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { useCreateReview, usePharmacies, usePharmacy, useReviews } from '@/lib/query/hooks'
import { Button } from '@/components/ui/button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import { ErrorState as DesignErrorState, LoadingState as DesignLoadingState } from '@/components/design/states'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Store,
  MapPin,
  Star,
  Clock,
  ShieldCheck,
  AlertTriangle,
  PlusCircle,
} from 'lucide-react'
import {
  AvailabilityPill,
  Currency,
  Freshness,
} from '@/components/app/common/states'
import { StarDisplay, StarPicker } from './reviews'
import { toast } from 'sonner'
import { EmptyArt, fmtDate, fmtRating, safeNumber, ShowMore, SortSelect, tOr, useVisibleCount, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface Pharmacy {
  id: string
  name: string
  address: string
  city: string | null
  distanceKm: number | null
  rating: number
  ratingCount?: number | null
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
  const guard = useInFlightGuard()
  const reviewsQuery = useReviews<{ items: PharmacyReview[]; avgRating: number | null; ratingCount: number }>('PHARMACY', pharmacyId)
  const createReview = useCreateReview()
  const reviews = reviewsQuery.data?.items || []
  const avg = reviewsQuery.data?.avgRating ?? null
  const count = reviewsQuery.data?.ratingCount || 0
  const loading = reviewsQuery.isLoading
  const error = reviewsQuery.error ? friendlyError(reviewsQuery.error) : null
  const [writeOpen, setWriteOpen] = React.useState(false)
  const [rating, setRating] = React.useState(5)
  const [title, setTitle] = React.useState('')
  const [comment, setComment] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  const { refetch: refetchReviews } = reviewsQuery
  const load = React.useCallback(async () => { await refetchReviews() }, [refetchReviews])


  const submit = async () => {
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      await createReview.mutateAsync({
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
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="space-y-2 py-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-card" />
        ))}
      </div>
    )
  }
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  return (
    <div className="space-y-3">
      {/* Summary + write */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-3">
          <StarDisplay value={avg || 0} size={18} />
          <div className="text-base text-sw-ink">
            <span className="text-lg font-semibold text-sw-forest">{fmtRating(avg)}</span>
            <span className="text-sw-muted"> {t('pat2.pharm.reviewsCount', { count })}</span>
          </div>
        </div>
        <Button size="sm" variant="outline" className="min-h-12" onClick={() => setWriteOpen(true)}>
          <PlusCircle className="h-4 w-4" />
          {t('review.write')}
        </Button>
      </div>

      {reviews.length === 0 ? (
        <EmptyArt kind="search"
         
          title={t('review.noReviews')}
          sub={t('pat2.pharm.firstReview', { name: pharmacyName })}
        />
      ) : (
        <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
          {reviews.map((r) => (
            <div key={r.id} className="space-y-1.5 p-card p-4">
              <div className="flex items-center gap-2">
                <StarDisplay value={r.rating} />
                {r.title && <span className="text-lg font-semibold text-sw-forest">{r.title}</span>}
              </div>
              {r.comment && <p className="whitespace-pre-wrap text-base leading-relaxed text-sw-muted">{r.comment}</p>}
              <Freshness updatedAt={r.createdAt} />
            </div>
          ))}
        </div>
      )}

      {/* Write dialog */}
      <Dialog open={writeOpen} onOpenChange={setWriteOpen}>
        <DialogContent showCloseButton={false} className="rounded-card border-sw-hairline bg-sw-cream text-sw-ink sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 pe-12">
              <Star className="h-6 w-6 fill-sw-olive text-sw-olive" aria-hidden />
              {t('review.write')}
            </DialogTitle>
            <DialogDescription>{pharmacyName}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink text-base text-sw-forest">{t('review.rating')}</p>
              <StarPicker value={rating} onChange={setRating} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pharmacy-review-title" className="text-base font-semibold text-sw-forest">{t('review.titleField')}</Label>
              <input
                id="pharmacy-review-title"
                className="min-h-14 w-full rounded-2xl border border-input bg-sw-card px-5 text-lg text-sw-ink outline-none transition-colors placeholder:text-sw-muted focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('review.titleField')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pharmacy-review-comment" className="text-base font-semibold text-sw-forest">{t('review.comment')}</Label>
              <Textarea
                id="pharmacy-review-comment"
                rows={4}
                maxLength={2000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('review.comment')}
                className="rounded-card border-input bg-sw-card px-5 py-3 text-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" className="min-h-12" onClick={() => setWriteOpen(false)}>{t('common.cancel')}</Button>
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
  const addToCart = useAppStore((s) => s.addToCart)
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null)
  const pharmaciesQuery = usePharmacies<{ items: Pharmacy[] }>({
    verifiedOnly: true,
    ...(coords ? { lat: coords.lat, lng: coords.lng, radiusKm: 25 } : {}),
  })
  const pharmacies = pharmaciesQuery.data?.items || []
  const loading = pharmaciesQuery.isLoading
  const error = pharmaciesQuery.error ? friendlyError(pharmaciesQuery.error) : null
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState<'nearest' | 'rating' | 'name'>('nearest')
  const [inventorySearch, setInventorySearch] = React.useState('')
  const [inventorySort, setInventorySort] = React.useState('name')
  const visible = useVisibleCount(12, `${search}|${sort}`)
  const inventoryVisible = useVisibleCount(20, `${inventorySearch}|${inventorySort}|${selectedId}`)
  const [open, setOpen] = React.useState(false)
  const detailQuery = usePharmacy<{ pharmacy: Pharmacy; inventory: InventoryItem[]; summary: any }>(open ? selectedId : null)
  const selected: PharmacyDetail | null = detailQuery.data
    ? { ...detailQuery.data.pharmacy, inventory: detailQuery.data.inventory, summary: detailQuery.data.summary }
    : null
  const loadingDetail = detailQuery.isFetching

  const { refetch } = pharmaciesQuery
  const load = React.useCallback(() => { refetch() }, [refetch])

  React.useEffect(() => {
    if (detailQuery.error) {
      toast.error(friendlyError(detailQuery.error))
      setOpen(false)
    }
  }, [detailQuery.error])

  const openPharmacy = async (p: Pharmacy) => {
    setSelectedId(p.id)
    setOpen(true)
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
    toast.success(t('pat.addedToCartName', { name: inv.medicine.name }))
  }

  const visiblePharmacies = pharmacies
    .filter((ph) => !search.trim() ||
      `${ph.name} ${ph.city || ''} ${ph.pincode || ''} ${ph.address}`.toLowerCase()
        .includes(search.trim().toLowerCase()))
    .sort((a, b) =>
      sort === 'name' ? String(a.name || '').localeCompare(String(b.name || ''))
      : sort === 'rating' ? safeNumber(b.rating) - safeNumber(a.rating)
      : safeNumber(a.distanceKm, 9999) - safeNumber(b.distanceKm, 9999))

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  return (
    <div className="space-y-6 pb-4 text-sw-ink sm:space-y-8">
      <div>
        <Eyebrow>{t('pat2.pharm.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[2rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.375rem]">
          {t('ph.title')}{' '}
          <span className="text-sw-olive">{t('pat2.pharm.accent')}</span>
        </h1>
        <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pat.pharmaciesSub')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-14 min-w-56 flex-1 items-center gap-3 rounded-2xl border border-input bg-sw-card px-5 focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40">
          <span className="sr-only">{t('pat.searchPharmacies')}</span>
          <input
            type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={t('pat.searchPharmacies')}
            className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
          />
        </label>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          aria-label={t('common.sort')}
          className="min-h-14 rounded-2xl border border-input bg-sw-card px-4 text-base font-semibold text-sw-forest"
        >
          <option value="nearest">{t('pat.sortNearest')}</option>
          <option value="rating">{t('pat.sortRating')}</option>
          <option value="name">{t('pat.sortName')}</option>
        </select>
        {!coords && (
          <Button
            variant="outline" className="min-h-14 rounded-full px-5"
            onClick={() => {
              if (!navigator.geolocation) { toast.error(t('pat.locationDenied')); return }
              navigator.geolocation.getCurrentPosition(
                (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
                () => toast.error(t('pat.locationDenied')),
                { timeout: 8000, maximumAge: 600000 },
              )
            }}
          >
            {t('pat.useLocation')}
          </Button>
        )}
      </div>

      {visiblePharmacies.length === 0 ? (
        pharmacies.length > 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : (
          <EmptyArt kind="search" title={t('pat.noVerifiedPharmacies')} sub={t('pat2.pharm.emptyMsg')} />
        )
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visiblePharmacies.slice(0, visible.count).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => openPharmacy(p)}
              className="p-card p-rise flex flex-col p-5 text-start transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]"
            >
              <span className="flex w-full items-start gap-3">
                <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                  <Store className="h-7 w-7" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block line-clamp-2 break-words text-xl font-semibold leading-snug text-sw-forest">{p.name}</span>
                  <Sticker tone="lime" className="mt-1.5 px-3 py-1">
                    <ShieldCheck aria-hidden /> {t('ph.approved')}
                  </Sticker>
                </span>
                {p.distanceKm != null && (
                  <Sticker tone="white" className="shrink-0 px-3 py-1">
                    {t('pat2.common.km', { distance: p.distanceKm })}
                  </Sticker>
                )}
              </span>

              <span className="mt-4 flex items-start gap-2 text-base leading-relaxed text-sw-muted">
                <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                <span className="line-clamp-2">{p.address}{p.city ? `, ${p.city}` : ''}</span>
              </span>

              <span className="mt-4 flex w-full items-center justify-between gap-3 border-t border-sw-hairline pt-4 text-base">
                {p.rating > 0 && (p.ratingCount ?? 0) > 0 ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sw-forest">
                    <Star className="h-5 w-5 fill-sw-olive text-sw-olive" aria-hidden />
                    {fmtRating(p.rating)} ({p.ratingCount})
                  </span>
                ) : <span />}
                {p.operatingHours && (
                  <span className="inline-flex items-center gap-1.5 text-sw-muted">
                    <Clock className="h-5 w-5" aria-hidden /> {p.operatingHours}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      <ShowMore shown={Math.min(visible.count, visiblePharmacies.length)} total={visiblePharmacies.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, visiblePharmacies.length)} of ${visiblePharmacies.length}`, { shown: Math.min(visible.count, visiblePharmacies.length), total: visiblePharmacies.length })} />

      {/* Pharmacy inventory dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-cream text-sw-ink sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-2xl font-medium text-sw-forest pe-12">
              <Store className="h-6 w-6 text-sw-olive" aria-hidden />
              {selected?.name || t('med.pharmacy')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {selected ? (
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-5 w-5 shrink-0" aria-hidden />
                  {selected.address}{selected.city ? `, ${selected.city}` : ''}
                </span>
              ) : (
                t('pat.loadingPharmacy')
              )}
            </DialogDescription>
          </DialogHeader>

          {loadingDetail ? (
            <div className="space-y-3 py-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-20 w-full rounded-card" />
              ))}
            </div>
          ) : selected ? (
            <Tabs defaultValue="inventory" className="w-full">
              <TabsList className="grid h-auto w-full grid-cols-2 rounded-full bg-sw-mint p-1">
                <TabsTrigger value="inventory" className="min-h-12 rounded-full text-base">{t('ph.inventory')}</TabsTrigger>
                <TabsTrigger value="reviews" className="min-h-12 gap-1.5 rounded-full text-base">
                  <Star className="h-5 w-5" aria-hidden />
                  {t('review.reviewsTab')}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="inventory" className="mt-4 space-y-4">
                {/* Summary */}
                {selected.summary && (
                  <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                    <div className="rounded-card bg-sw-card p-3">
                      <div className="text-2xl font-semibold text-sw-forest">{selected.summary.totalSkus}</div>
                      <div className="text-sm text-sw-muted">{t('pat.skus')}</div>
                    </div>
                    <div className="rounded-card bg-sw-mint p-3 text-sw-forest">
                      <div className="text-2xl font-semibold">{selected.summary.inStock}</div>
                      <div className="text-sm">{t('pat.inStock')}</div>
                    </div>
                    <div className="rounded-card bg-sw-sage p-3 text-sw-forest">
                      <div className="text-2xl font-semibold">{selected.summary.lowStock}</div>
                      <div className="text-sm">{t('pat.lowStock')}</div>
                    </div>
                    <div className="rounded-card bg-destructive/10 p-3 text-destructive">
                      <div className="text-2xl font-semibold">{selected.summary.nearExpiry}</div>
                      <div className="text-sm">{t('pat.nearExpiry')}</div>
                    </div>
                  </div>
                )}

                {/* Inventory */}
                <div className="max-h-[50vh] space-y-3 overflow-y-auto pe-1">
                  <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-input bg-sw-card px-4">
                    <span className="sr-only">{t('common.search')}</span>
                    <input
                      type="search" value={inventorySearch} onChange={(e) => setInventorySearch(e.target.value)}
                      placeholder={t('common.search')}
                      className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-sw-muted" role="status">
                      {tOr(t, 'pat2.common.showing', `Showing ${Math.min(inventoryVisible.count, (selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length)} of ${(selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length}`, { shown: Math.min(inventoryVisible.count, (selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length), total: (selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length })}
                    </span>
                    <SortSelect value={inventorySort} onChange={setInventorySort} label={t('common.sort')}
                      options={[
                        { value: 'name', label: t('pat.sortName') },
                        { value: 'price', label: tOr(t, 'pat2.pharm.sortPrice', 'Lowest price') },
                      ]} />
                  </div>
                  {(selected.inventory || []).length === 0 ? (
                    <EmptyArt kind="search" title={t('pat.noInventory')} />
                  ) : !(selected.inventory || []).some((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))) ? (
                    <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
                      action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setInventorySearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
                  ) : (
                    (selected.inventory || [])
                      .filter((inv) => inv?.medicine?.name)
                      .filter((inv) => !inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))
                      .sort((a, b) => inventorySort === 'price'
                        ? safeNumber(a.sellingPrice, Number.MAX_SAFE_INTEGER) - safeNumber(b.sellingPrice, Number.MAX_SAFE_INTEGER)
                        : String(a.medicine.name).localeCompare(String(b.medicine.name)))
                      .slice(0, inventoryVisible.count)
                      .map((inv) => (
                      <div
                        key={inv.id}
                        className="flex flex-col gap-3 p-card p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="min-w-0 break-words text-lg font-semibold text-sw-forest">{inv.medicine.name}</div>
                            {inv.medicine.prescriptionRequired && (
                              <Sticker tone="sage" className="px-2.5 py-1">{t('pat2.common.rx')}</Sticker>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-x-2 text-base text-sw-muted">
                            {inv.medicine.genericName && <span>{inv.medicine.genericName}</span>}
                            {inv.medicine.strength && <span>• {inv.medicine.strength}</span>}
                            {inv.batchNumber && <span>• {t('pat2.common.batch', { batch: inv.batchNumber })}</span>}
                            {inv.expiryDate && (
                              <span>• {t('pat2.common.expiry', { date: fmtDate(inv.expiryDate) })}</span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-base text-sw-muted">
                            <AvailabilityPill status={inv.availabilityStatus} t={t} />
                            <span>{t('pat2.common.qty', { count: inv.quantity })}</span>
                            <span className="text-lg font-semibold text-sw-forest"><Currency amount={inv.sellingPrice} /></span>
                            <Freshness updatedAt={inv.updatedAt} />
                          </div>
                        </div>
                        <Button
                          size="sm"
                          className="min-h-12 shrink-0"
                          disabled={inv.availabilityStatus === 'OUT_OF_STOCK'}
                          onClick={() => handleAddFromInventory(inv)}
                        >{t('pat.addToCart')}</Button>
                      </div>
                    ))
                  )}
                  <ShowMore shown={Math.min(inventoryVisible.count, (selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length)}
                    total={(selected.inventory || []).filter((inv) => inv?.medicine?.name && (!inventorySearch.trim() || inv.medicine.name.toLowerCase().includes(inventorySearch.trim().toLowerCase()))).length}
                    onMore={inventoryVisible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
                    countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(inventoryVisible.count, (selected.inventory || []).length)} of ${(selected.inventory || []).length}`, { shown: Math.min(inventoryVisible.count, (selected.inventory || []).length), total: (selected.inventory || []).length })} />
                </div>

                {selected.summary && selected.summary.nearExpiry > 0 && (
                  <div className="flex items-start gap-3 rounded-card bg-sw-mint px-4 py-3 text-base leading-relaxed text-sw-forest">
                    <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
                    <span>{t('pat2.pharm.nearExpiryMsg', { count: selected.summary.nearExpiry })}</span>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="reviews" className="mt-4">
                <PharmacyReviewsTab pharmacyId={selected.id} pharmacyName={selected.name} />
              </TabsContent>
            </Tabs>
          ) : (
            <EmptyArt kind="search" title={t('pat.pharmacyNotFound')} />
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" className="min-h-12" onClick={() => setOpen(false)}>{t('common.close')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
