'use client'

import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from '@/components/ui/select'
import {
  Pill, RefreshCw, Search, Package, FlaskConical, ShoppingCart, Tag, ImageUp, Loader2,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, Currency,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'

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

  const [medicines, setMedicines] = React.useState<Medicine[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [rxFilter, setRxFilter] = React.useState<RxFilter>('all')
  const [uploadingId, setUploadingId] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Medicine[]; total: number }>('/medicines?limit=200')
      setMedicines(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // Real product photo upload only — AI-generated fake packaging was
  // removed server-side (HIGH 23); the server re-checks admin/verified.
  const uploadImage = async (m: Medicine, file: File | null) => {
    if (!file) return
    setUploadingId(m.id)
    try {
      const form = new FormData()
      form.set('file', file)
      const res = await api.postForm<{ imageUrl: string }>(`/medicines/${m.id}/image`, form)
      setMedicines((prev) => prev.map((x) => x.id === m.id ? { ...x, imageUrl: res.imageUrl } : x))
      toast.success(t('med.image.uploaded'))
    } catch (e: any) {
      toast.error(e?.message || t('med.image.failed'))
    } finally {
      setUploadingId(null)
    }
  }

  const filtered = medicines.filter((m) => {
    if (rxFilter === 'rx' && !m.prescriptionRequired) return false
    if (rxFilter === 'otc' && m.prescriptionRequired) return false
    if (search.trim()) {
      const q = search.toLowerCase()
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

  const rxCount = medicines.filter((m) => m.prescriptionRequired).length
  const otcCount = medicines.length - rxCount

  const stats = [
    { label: t('admin4.medicines.totalMedicines'), value: medicines.length, icon: Pill, color: 'text-sw-forest bg-sw-mint' },
    { label: t('med.prescriptionRequired'), value: rxCount, icon: FlaskConical, color: 'bg-sw-sage text-sw-forest' },
    { label: t('med.otc'), value: otcCount, icon: ShoppingCart, color: 'text-sw-forest bg-sw-mint' },
    { label: t('admin4.coupons.categories'), value: categories, icon: Tag, color: 'text-sw-forest bg-sw-mint' },
  ]

  return (
    <div className="space-y-6 pb-6 text-sw-ink">
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="min-w-0">
          <Eyebrow className="text-sw-forest">{t('admin4.medicines.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
            {t('admin.medicines')}
          </h1>
          <p className="mt-3 max-w-2xl text-lg text-sw-muted">{t('admin4.medicines.readOnlyMedicineMasterCatalogueTop')}</p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><span className="text-6xl font-medium tabular-nums tracking-tight text-sw-forest">{medicines.length}</span><span className="text-lg text-sw-muted">{t('admin4.medicines.queueLabel')}</span></p>
        </div>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </section>

      {/* Stats */}
      {!loading && !error && medicines.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stats.map((s, i) => (
            <Card key={i}>
              <CardContent className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] text-sw-muted line-clamp-1">{s.label}</span>
                  <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${s.color}`}>
                    <s.icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <div className="text-4xl font-medium tracking-tight tabular-nums text-sw-forest">{s.value}</div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-sw-muted" aria-hidden="true" />
          <Input
            placeholder={t('admin4.medicines.searchByNameSaltManufacturerCategory')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-full bg-sw-card ps-11 text-base"
            aria-label={t('admin4.medicines.searchMedicines')}
          />
        </div>
        <Select value={rxFilter} onValueChange={(v) => setRxFilter(v as RxFilter)}>
          <SelectTrigger className="w-full rounded-full bg-sw-card text-base sm:w-[200px]" aria-label={t('admin4.medicines.filterByPrescription')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('pub.cat.all')}</SelectItem>
            <SelectItem value="rx">{t('admin4.medicines.rxOnly')}</SelectItem>
            <SelectItem value="otc">{t('admin4.medicines.otcOnly')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Pill}
          title={search || rxFilter !== 'all' ? t('admin4.medicines.noMatchingMedicines') : t('admin4.medicines.noMedicinesInCatalogue')}
          message={search || rxFilter !== 'all' ? t('admin4.audit.tryAdjustingYourFilters') : t('admin4.medicines.medicinesWillAppearHereOnceLoaded')}
        />
      ) : (
        <>
          {/* Ledger rows — card rows at every width, never h-scroll */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.slice(0, 100).map((m) => (
              <Card key={m.id}>
                <CardContent className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <MedicineImage name={m.name} imageUrl={m.imageUrl} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 break-words text-lg font-semibold text-sw-forest">
                        <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />{m.name}
                      </div>
                      <div className="text-[13px] text-sw-muted">
                        {m.genericName || '—'}{m.composition ? ` · ${m.composition}` : ''}
                      </div>
                    </div>
                    {m.prescriptionRequired ? (
                      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/40 text-[13px] shrink-0">
                        <FlaskConical className="h-3 w-3 me-1" />{t('pat2.common.rx')}</Badge>
                    ) : (
                      <Badge variant="outline" className="bg-sw-mint text-sw-forest border-sw-hairline text-[13px] shrink-0">
                        <ShoppingCart className="h-3 w-3 me-1" />{t('med.otc')}</Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[13px] text-sw-muted">
                    {m.manufacturer && <div>{t('admin4.medicines.manufacturer')}<span className="text-sw-ink">{m.manufacturer}</span></div>}
                    {m.strength && <div>{t('admin4.medicines.strength')}<span className="text-sw-ink">{m.strength}</span></div>}
                    {m.form && <div>{t('admin4.coupons.form')}<span className="text-sw-ink capitalize">{m.form}</span></div>}
                    {m.category && <div>{t('admin4.medicines.category')}<span className="text-sw-ink">{m.category}</span></div>}
                    {m.packSize && <div>{t('admin4.medicines.pack')}<span className="text-sw-ink">{m.packSize}</span></div>}
                  </div>
                  {m.mrp != null && (
                    <div className="flex items-center justify-between text-base pt-1.5 border-t border-sw-hairline">
                      <span className="text-[13px] text-sw-muted">{t('phdash.mrp')}</span>
                      <span className="text-lg font-semibold tabular-nums text-sw-forest"><Currency amount={m.mrp} /></span>
                    </div>
                  )}
                  <label className="block cursor-pointer rounded-full focus-within:ring-[3px] focus-within:ring-sw-olive/50">
                    <span className="sr-only">{t('med.image.upload')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={uploadingId === m.id}
                      onChange={(e) => { void uploadImage(m, e.target.files?.[0] ?? null); e.target.value = '' }}
                    />
                    <span className="pressable inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest transition-colors hover:bg-sw-sage">
                      {uploadingId === m.id ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <ImageUp className="size-5" aria-hidden="true" />}
                      {t('med.image.upload')}
                    </span>
                  </label>
                </CardContent>
              </Card>
            ))}
          </div>

          {filtered.length > 100 && (
            <p className="text-[13px] text-sw-muted text-center pt-2 inline-flex items-center justify-center gap-1">
              <Package className="h-3 w-3" />
              {t('admin4.medicines.showingFirst', { total: filtered.length })}
            </p>
          )}
        </>
      )}
    </div>
  )
}
