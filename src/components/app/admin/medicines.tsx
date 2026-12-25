'use client'

import { fmtNumber } from '@/components/app/common/format-date'
import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { AdminHero, HeroStat, SkeletonRows, KpiGrid, BarRow, safeNum, safeArr, RefreshError } from './shared'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { StatHero } from '@/components/design/stat-hero'
import { Segmented } from '@/components/design/segmented'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Pill, RefreshCw, Search, Package, FlaskConical, ShoppingCart, Tag, ImageUp, Loader2,
} from 'lucide-react'
import { ErrorState, Currency } from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fileProblem } from '@/components/app/common/validate'

interface Medicine {
  id: string
  name: string
  genericName?: string | null
  composition?: string | null
  manufacturer?: string | null
  strength?: string | null
  form?: string | null
  packSize?: string | null
  category?: string | null
  prescriptionRequired: boolean
  schedule?: string | null
  mrp?: number | null
  imageUrl?: string | null
}

type RxFilter = 'all' | 'rx' | 'otc'

export function AdminMedicines() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()

  const [medicines, setMedicines] = React.useState<Medicine[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [rxFilter, setRxFilter] = React.useState<RxFilter>('all')
  const [uploadingId, setUploadingId] = React.useState<string | null>(null)
  const [total, setTotal] = React.useState(0)
  const [visible, setVisible] = React.useState(100)
  const [page, setPage] = React.useState(1)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [schedule, setSchedule] = React.useState('all')
  const loadRef = React.useRef(false)
  const uploadRef = React.useRef<string | null>(null)

  const load = React.useCallback(async () => {
    if (loadRef.current) return
    loadRef.current = true
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Medicine[]; total: number }>('/medicines?limit=200&page=1')
      const items = safeArr<Medicine>(data?.items).filter((m) => m && m.id)
        .map((m) => ({ ...m, name: m.name || '—', mrp: m.mrp == null ? null : safeNum(m.mrp) }))
      setMedicines(items); setTotal(safeNum(data?.total, items.length)); setPage(1); setVisible(100)
    } catch (e) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      loadRef.current = false
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Silent 200 cap nahi: total ke muqable loaded count dikhta hai aur
  // agla page yahi se aata hai (search/filter loaded hisse par hai).
  const loadMore = async () => {
    if (loadingMore || medicines.length >= total) return
    setLoadingMore(true)
    try {
      const next = page + 1
      const data = await api.get<{ items: Medicine[]; total: number }>(`/medicines?limit=200&page=${next}`)
      setMedicines((prev) => {
        const seen = new Set(prev.map((m) => m.id))
        return [...prev, ...safeArr<Medicine>(data?.items).filter((m) => m && m.id && !seen.has(m.id))]
      })
      setTotal(safeNum(data?.total, total))
      setPage(next)
      setVisible((v) => v + 200)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setLoadingMore(false)
    }
  }

  // Real product photo upload only — AI-generated fake packaging was
  // removed server-side (HIGH 23); the server re-checks admin/verified.
  const uploadImage = async (m: Medicine, file: File | null) => {
    if (!file || uploadRef.current) return
    if (fileProblem(file, { kinds: ['image'] })) { toast.error(t('common.error')); return }
    if (!await confirm(`${m.name} — ${file.name}?`)) return
    uploadRef.current = m.id
    setUploadingId(m.id)
    try {
      const form = new FormData()
      form.set('file', file)
      const res = await api.postForm<{ imageUrl: string }>(`/medicines/${m.id}/image`, form)
      setMedicines((prev) => prev.map((x) => x.id === m.id ? { ...x, imageUrl: res.imageUrl } : x))
      toast.success(t('med.image.uploaded'))
    } catch (e) {
      toast.error(friendlyError(e, t('common.error')))
    } finally {
      uploadRef.current = null
      setUploadingId(null)
    }
  }

  const filtered = medicines.filter((m) => {
    if (rxFilter === 'rx' && !m.prescriptionRequired) return false
    if (rxFilter === 'otc' && m.prescriptionRequired) return false
    if (schedule !== 'all' && (m as any).schedule !== schedule) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      return [m.name, m.genericName, m.composition, m.manufacturer, m.category]
        .filter(Boolean).some((v) => (v as string).toLowerCase().includes(q))
    }
    return true
  })

  const categories = React.useMemo(() => {
    const set = new Set<string>()
    for (const m of medicines) if (m.category) set.add(m.category)
    return set.size
  }, [medicines])

  const schedules = React.useMemo(
    () => Array.from(new Set(medicines.map((m) => m.schedule).filter(Boolean))) as string[],
    [medicines],
  )
  const rxCount = medicines.filter((m) => m.prescriptionRequired).length
  const otcCount = medicines.length - rxCount


  return (
    <div className="space-y-5 pb-8 text-sw-ink">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.medicines.eyebrow')}
        title={t('admin.medicines')}
        sub={t('admin4.medicines.readOnlyMedicineMasterCatalogueTop')}
        value={fmtNumber(total)}
        valueLabel={t('admin6.medicines.catalogueLabel')}
        action={(
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')} disabled={loading} aria-busy={loading || undefined} className="min-h-12 w-12 rounded-full px-0 sm:w-auto sm:px-5">
            <RefreshCw className={loading ? 'h-4 w-4 motion-safe:animate-spin' : 'h-4 w-4'} aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
        )}
      >
        <div className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
          <HeroStat label={t('admin4.medicines.totalMedicines')} value={total} sub={`${medicines.length}/${total}`} />
          <HeroStat label={t('med.prescriptionRequired')} value={rxCount} sub={medicines.length > 0 ? t('admin6.medicines.rxShare', { pct: Math.round((rxCount / medicines.length) * 100) }) : undefined} />
          <HeroStat label={t('med.otc')} value={otcCount} />
          <HeroStat label={t('admin4.coupons.categories')} value={categories} sub={t('admin6.medicines.withPhoto', { n: medicines.filter((m) => m.imageUrl).length })} />
        </div>
      </AdminHero>

      {!loading && !error && medicines.length > 0 && (
        <KpiGrid>
          <StatHero label={t('admin4.medicines.totalMedicines')} value={medicines.length} icon={<Pill aria-hidden />} tone="forest" />
          <StatHero label={t('med.prescriptionRequired')} value={rxCount} icon={<FlaskConical aria-hidden />} tone="mint" />
          <StatHero label={t('med.otc')} value={otcCount} icon={<ShoppingCart aria-hidden />} />
          <StatHero label={t('admin4.coupons.categories')} value={categories} icon={<Tag aria-hidden />} tone="mint" sub={t('admin6.medicines.withPhoto', { n: medicines.filter((m) => m.imageUrl).length })} />
        </KpiGrid>
      )}

      {!loading && !error && medicines.length > 0 && (
        <SectionCard eyebrow={t('admin6.medicines.mixEyebrow')} title={t('admin6.medicines.mixTitle')}>
          <BarRow label={t('med.prescriptionRequired')} value={rxCount} pct={medicines.length > 0 ? (rxCount / medicines.length) * 100 : 0} tone="forest" />
          <BarRow label={t('med.otc')} value={otcCount} pct={medicines.length > 0 ? (otcCount / medicines.length) * 100 : 0} tone="lime" />
          <BarRow label={t('admin6.medicines.photoCoverage')} value={`${medicines.filter((m) => m.imageUrl).length}/${medicines.length}`} pct={medicines.length > 0 ? (medicines.filter((m) => m.imageUrl).length / medicines.length) * 100 : 0} tone="olive" sub={t('admin6.medicines.photoNote')} />
        </SectionCard>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.medicines.searchByNameSaltManufacturerCategory')}
            value={search}
            onChange={(e) => { setSearch(e.target.value); setVisible(100) }}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.medicines.searchMedicines')}
          />
        </div>
        <div className="w-full sm:w-auto sm:min-w-80">
          <Segmented
            ariaLabel={t('admin4.medicines.filterByPrescription')}
            value={rxFilter}
            onChange={(v) => { setRxFilter(v as RxFilter); setVisible(100) }}
            options={[
              { value: 'all', label: t('pub.cat.all'), badge: medicines.length },
              { value: 'rx', label: t('admin4.medicines.rxOnly'), badge: rxCount },
              { value: 'otc', label: t('admin4.medicines.otcOnly'), badge: otcCount },
            ]}
          />
        </div>
      </div>

      {schedules.length > 0 ? (
        <Select value={schedule} onValueChange={(v) => { setSchedule(v); setVisible(100) }}>
          <SelectTrigger className="w-full rounded-full bg-sw-card text-base sm:w-[220px]" aria-label={t('admin4.medicines.category')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('pub.cat.all')}</SelectItem>
            {schedules.map((sc) => <SelectItem key={sc} value={sc}>{sc}</SelectItem>)}
          </SelectContent>
        </Select>
      ) : null}
      {error && medicines.length > 0 ? <RefreshError message={error} retryLabel={t('common.retry')} onRetry={load} /> : null}
      {loading && medicines.length === 0 ? (
        <SkeletonRows label={t('common.loading')} rows={6} />
      ) : error && medicines.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind={search || rxFilter !== 'all' ? 'search' : 'pill'}
          title={search || rxFilter !== 'all' ? t('admin4.medicines.noMatchingMedicines') : t('admin4.medicines.noMedicinesInCatalogue')}
          sub={search || rxFilter !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.medicines.medicinesWillAppearHereOnceLoaded')}
          action={search || rxFilter !== 'all' || schedule !== 'all' ? (
            <Button variant="outline" className="min-h-12" onClick={() => { setSearch(''); setRxFilter('all'); setSchedule('all'); setVisible(100) }}>
              {t('v6.doc.common.clearSearch')}
            </Button>
          ) : undefined}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, visible).map((m) => (
              <Card key={m.id}>
                <CardContent className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <MedicineImage name={m.name} imageUrl={m.imageUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 break-words text-lg font-bold text-sw-forest">
                        <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{m.name}
                      </div>
                      <div className="text-sm text-sw-muted">
                        {m.genericName || '—'}{m.composition ? ` · ${m.composition}` : ''}
                      </div>
                    </div>
                    {m.prescriptionRequired ? (
                      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 text-sm shrink-0">
                        <FlaskConical className="h-3 w-3 me-1" />{t('pat2.common.rx')}</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline text-sm shrink-0">
                        <ShoppingCart className="h-3 w-3 me-1" />{t('med.otc')}</Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-sm text-sw-muted">
                    {m.manufacturer && <div>{t('admin4.medicines.manufacturer')}<span className="text-sw-ink">{m.manufacturer}</span></div>}
                    {m.strength && <div>{t('admin4.medicines.strength')}<span className="text-sw-ink">{m.strength}</span></div>}
                    {m.form && <div>{t('admin4.coupons.form')}<span className="text-sw-ink capitalize">{m.form}</span></div>}
                    {m.category && <div>{t('admin4.medicines.category')}<span className="text-sw-ink">{m.category}</span></div>}
                    {m.packSize && <div>{t('admin4.medicines.pack')}<span className="text-sw-ink">{m.packSize}</span></div>}
                  </div>
                  {m.mrp != null && (
                    <div className="flex items-center justify-between text-base pt-1.5 border-t border-sw-hairline">
                      <span className="text-sm text-sw-muted">{t('phdash.mrp')}</span>
                      <span className="text-lg font-bold tabular-nums text-sw-forest"><Currency amount={m.mrp} /></span>
                    </div>
                  )}
                  <label className="block cursor-pointer rounded-full focus-within:ring-[3px] focus-within:ring-sw-olive">
                    <span className="sr-only">{t('med.image.upload')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingId === m.id}
                      onChange={(e) => { void uploadImage(m, e.target.files?.[0] ?? null); e.target.value = '' }}
                    />
                    <span className="pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest transition-colors hover:bg-sw-sage">
                      {uploadingId === m.id ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <ImageUp className="size-5" aria-hidden="true" />}
                      {t('med.image.upload')}
                    </span>
                  </label>
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="text-center text-sm font-semibold tabular-nums text-sw-muted" aria-live="polite">
            {Math.min(visible, filtered.length)} / {filtered.length} · {medicines.length} / {total}
          </p>
          {medicines.length < total && (
            <button type="button" onClick={() => void loadMore()} disabled={loadingMore} aria-busy={loadingMore || undefined}
              className="mx-auto flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest disabled:opacity-60">
              {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Package className="h-4 w-4" aria-hidden />}
              {t('common.viewAll')} ({medicines.length}/{total})
            </button>
          )}
          {filtered.length > visible && (
            <button type="button" onClick={() => setVisible((v) => v + 100)}
              className="mx-auto flex min-h-12 items-center gap-1 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest">
              <Package className="h-4 w-4" />
              {t('common.viewAll')} ({visible}/{filtered.length})
            </button>
          )}
        </>
      )}
    </div>
  )
}
