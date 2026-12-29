'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  FlaskConical,
  MapPin,
  Star,
  Clock,
  ShieldCheck,
  Home,
  Droplet,
  FileText,
  ChevronRight,
  Award,
  ArrowUpRight,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, fmtDate, fmtRating, safeNumber, statusLabel, SortSelect, ShowMore, tOr, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

interface Lab {
  id: string
  name: string
  ownerName: string | null
  address: string
  city: string | null
  state: string | null
  pincode: string | null
  distanceKm: number | null
  rating: number
  operatingHours: string | null
  homeCollection: boolean
  serviceRadiusKm: number
  verificationStatus: string
  // Present only as verified=true when admin-verified + unexpired (server).
  nabl?: { verified: boolean; number: string | null; validUntil: string | null }
}

interface LabTest {
  id: string
  name: string
  category: string
  description: string | null
  price: number
  fastingRequired: boolean
  reportTime: string | null
  sampleType: string | null
  active: boolean
}

interface LabOrder {
  id: string
  orderCode: string
  status: string
  scheduledAt: string
  price: number
  test: { id: string; name: string }
  lab: { id: string; name: string }
}

interface LabDetail extends Lab {
  tests?: LabTest[]
}

export function LabsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [labs, setLabs] = React.useState<Lab[]>([])
  const [orders, setOrders] = React.useState<LabOrder[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<LabDetail | null>(null)
  const [loadingDetail, setLoadingDetail] = React.useState(false)
  const [ordersError, setOrdersError] = React.useState(false)
  const [labSearch, setLabSearch] = React.useState('')
  const [testSearch, setTestSearch] = React.useState('')
  const [sort, setSort] = React.useState('rating')
  const [testSort, setTestSort] = React.useState('name')
  const visible = useVisibleCount(12, `${labSearch}|${sort}`)
  const detailSeqRef = React.useRef(0)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const labsRes = await api.get<{ items: Lab[] }>('/labs?verifiedOnly=true')
      setLabs(labsRes.items || [])
      try {
        const ordersRes = await api.get<{ items: LabOrder[] }>('/lab-orders')
        setOrders(ordersRes.items || [])
        setOrdersError(false)
      } catch {
        setOrdersError(true)
      }
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openLab = async (l: Lab) => {
    const seq = ++detailSeqRef.current
    setOpen(true)
    setLoadingDetail(true)
    setSelected(null)
    setTestSearch('')
    try {
      const data = await api.get<{ lab: Lab; tests: LabTest[] }>(`/labs/${l.id}`)
      if (detailSeqRef.current !== seq) return
      setSelected({ ...(data.lab || l), tests: Array.isArray(data.tests) ? data.tests : [] })
    } catch (e) {
      if (detailSeqRef.current !== seq) return
      toast.error(friendlyError(e))
      setOpen(false)
    } finally {
      if (detailSeqRef.current === seq) setLoadingDetail(false)
    }
  }
  const visibleLabs = labs
    .filter((l) => !labSearch.trim() || `${l.name || ''} ${l.city || ''} ${l.address || ''}`.toLowerCase().includes(labSearch.trim().toLowerCase()))
    .sort((a, b) => sort === 'name'
      ? String(a.name || '').localeCompare(String(b.name || ''))
      : sort === 'distance'
        ? safeNumber(a.distanceKm, Number.MAX_SAFE_INTEGER) - safeNumber(b.distanceKm, Number.MAX_SAFE_INTEGER)
        : safeNumber(b.rating) - safeNumber(a.rating))

  const bookTest = (lab: Lab, test: LabTest) => {
    setOpen(false)
    setView('lab-booking', { labId: lab.id, testId: test.id })
  }

  if (loading && labs.length === 0) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error && labs.length === 0) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={
          <ArrowButton onClick={load}>
            {t('common.retry')}
          </ArrowButton>
        }
      />
    )
  }

  return (
    <div className="space-y-8 pb-10">
      <header>
        <Eyebrow>{t('pat2.labs.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
          {t('lab.title')}
        </h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">
          {t('lab.subtitle')}
        </p>
      </header>

      {/* Forest hero (showcase lab screen) — one card, one action */}
      <section className="p-focal p-6 text-sw-cream sm:p-8">
        <Eyebrow tone="lime">{t('lab.homeCollection')}</Eyebrow>
        <p className="mt-3 max-w-xl text-[1.625rem] font-medium leading-[1.2] tracking-tight">
          {t('pat3.labs.heroTitle')}
        </p>
        <p className="mt-2 max-w-xl text-base leading-relaxed text-sw-cream/85">
          {t('pat3.labs.heroBody')}
        </p>
        {labs.length > 0 && (
          <ArrowButton
            variant="lime"
            className="mt-6"
            onClick={() => document.getElementById('lab-list')?.scrollIntoView({ behavior: 'smooth' })}
          >
            {t('home.bookLab')}
          </ArrowButton>
        )}
      </section>

      <label className="flex min-h-14 max-w-xl items-center gap-3 rounded-2xl border border-input bg-sw-card px-5 focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40">
        <span className="sr-only">{t('pat.searchLabs')}</span>
        <input
          type="search" value={labSearch} onChange={(e) => setLabSearch(e.target.value)}
          placeholder={t('pat.searchLabs')}
          className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
        />
      </label>

      {labs.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base text-sw-muted" role="status">{tOr(t, 'pat2.labs.count', `${visibleLabs.length} labs`, { count: visibleLabs.length })}</p>
          <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
            options={[
              { value: 'rating', label: t('pat.sortRating') },
              { value: 'distance', label: t('pat.sortNearest') },
              { value: 'name', label: t('pat.sortName') },
            ]} />
        </div>
      ) : null}
      {labs.length === 0 ? (
        <EmptyArt kind="chart"
         
          title={t('pat.noLabsNearby')}
          sub={t('pat2.labs.emptyBody')}
        />
      ) : (
        <div id="lab-list" className="grid scroll-mt-24 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleLabs.slice(0, visible.count).map((l) => (
            <article
              key={l.id}
              className="p-card p-rise relative flex flex-col gap-4 p-5 transition-[color,background-color,border-color,transform] hover:border-sw-olive/60 sm:p-6 motion-safe:active:scale-[0.99]"
            >
              <div className="flex items-start gap-4">
                <span
                  aria-hidden
                  className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest"
                >
                  <FlaskConical className="size-7" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg leading-snug font-semibold text-sw-forest"><button type="button" onClick={() => openLab(l)} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">{l.name}</button></h2>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Sticker tone="sage">
                      <ShieldCheck aria-hidden />
                      {t('ph.approved')}
                    </Sticker>
                    {l.nabl?.verified && (
                      <Sticker tone="lime">
                        <Award aria-hidden />
                        NABL {l.nabl.number}
                      </Sticker>
                    )}
                    {l.distanceKm != null && Number.isFinite(l.distanceKm) && (
                      <Sticker>
                        <span className="tabular-nums">{safeNumber(l.distanceKm).toFixed(1)} km</span>
                      </Sticker>
                    )}
                  </div>
                </div>
              </div>

              <p className="flex items-start gap-2 text-base leading-relaxed text-sw-muted">
                <MapPin className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
                <span className="line-clamp-2">
                  {l.address}
                  {l.city ? `, ${l.city}` : ''}
                </span>
              </p>

              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-sw-hairline pt-4 text-base">
                {l.rating > 0 && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sw-forest">
                    <Star className="size-5 fill-sw-olive text-sw-olive" aria-hidden />
                    <span className="tabular-nums">{fmtRating(l.rating)}</span>
                  </span>
                )}
                {l.operatingHours && (
                  <span className="inline-flex items-center gap-1.5 text-sw-muted">
                    <Clock className="size-5 text-sw-olive" aria-hidden />
                    {l.operatingHours}
                  </span>
                )}
                {l.homeCollection && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-3 py-1.5 font-semibold text-sw-forest">
                    <Home className="size-5" aria-hidden />
                    {t('lab.homeCollection')}
                  </span>
                )}
                <span
                  aria-hidden
                  className="ms-auto flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
                >
                  <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      {labs.length > 0 && visibleLabs.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setLabSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, visibleLabs.length)} total={visibleLabs.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, visibleLabs.length)} of ${visibleLabs.length}`, { shown: Math.min(visible.count, visibleLabs.length), total: visibleLabs.length })} />
      {error ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}

      {/* My lab orders */}
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <Eyebrow>{t('pat2.labs.ordersEyebrow')}</Eyebrow>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">
              {t('lab.myOrders')}
            </h2>
          </div>
          {orders.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setView('lab-orders')}>
              {t('lab.viewOrders')}
              <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
            </Button>
          )}
        </div>
        {ordersError ? (
          <div className="space-y-3 rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base" role="alert">
            <p>{t('pat.ordersLoadFailed')}</p>
            <ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>
          </div>
        ) : orders.length === 0 ? (
          <EmptyArt kind="chart"
           
            title={t('lab.empty')}
            sub={t('pat.browseLabsMsg')}
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {orders.slice(0, 3).map((o) => (
              <article
                key={o.id}
                className="relative flex items-center justify-between gap-3 p-card p-5 transition-[color,background-color,border-color,transform] hover:border-sw-olive/60 motion-safe:active:scale-[0.99]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest"
                  >
                    <FileText className="size-6" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="break-words text-base font-semibold text-sw-forest">
                      <button type="button" onClick={() => setView('lab-orders', { id: o.id })} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">
                        {o.test?.name || t('lab.test')}
                      </button>
                    </h3>
                    <p className="truncate text-sm text-sw-muted">
                      {o.orderCode} · {o.lab?.name || t('lab.lab')} ·{' '}
                      {fmtDate(o.scheduledAt)}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge
                    status={o.status}
                    label={statusLabel(t, 'lab.status', o.status)}
                  />
                  <span
                    aria-hidden
                    className="flex size-11 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
                  >
                    <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Lab tests dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader className="text-start">
            <Eyebrow>{t('lab.tests')}</Eyebrow>
            <DialogTitle className="text-2xl font-medium tracking-tight text-sw-forest pe-12">
              {selected?.name || t('lab.lab')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {selected ? (
                <span className="flex items-start gap-1.5">
                  <MapPin className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
                  <span>
                    {selected.address}
                    {selected.city ? `, ${selected.city}` : ''}
                  </span>
                </span>
              ) : (
                t('pat.loadingLab')
              )}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="flex flex-wrap gap-2">
              {selected.nabl?.verified && (
                <Sticker tone="lime">
                  <Award aria-hidden />
                  NABL {selected.nabl.number}
                  {selected.nabl.validUntil
                    ? ` · ${fmtDate(selected.nabl.validUntil)}`
                    : ''}
                </Sticker>
              )}
              {selected.homeCollection ? (
                <span className="flex w-full items-start gap-2.5 rounded-card bg-sw-mint p-4 text-base text-sw-forest">
                  <Home className="mt-0.5 size-6 shrink-0" aria-hidden />
                  <span>
                    <span className="font-semibold">{t('lab.homeCollection')}</span>
                    <span className="block text-sw-muted">{t('lab.homeCollectionHint')}</span>
                  </span>
                </span>
              ) : (
                <span className="flex w-full items-start gap-2.5 rounded-card bg-sw-sage p-4 text-base text-sw-forest">
                  <MapPin className="mt-0.5 size-6 shrink-0 text-sw-olive" aria-hidden />
                  {t('pat.noHomeCollection')}
                </span>
              )}
            </div>
          )}

          {loadingDetail ? (
            <DesignLoadingState label={t('pat.loadingLab')} rows={4} />
          ) : selected ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-full border border-input bg-sw-card px-4">
                  <span className="sr-only">{t('common.search')}</span>
                  <input
                    type="search" value={testSearch} onChange={(e) => setTestSearch(e.target.value)}
                    placeholder={t('common.search')}
                    className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
                  />
                </label>
                <SortSelect value={testSort} onChange={setTestSort} label={t('common.sort')}
                  options={[
                    { value: 'name', label: t('pat.sortName') },
                    { value: 'price', label: tOr(t, 'pat2.labs.sortPrice', 'Lowest price') },
                  ]} />
              </div>
              {(selected.tests || []).length > 0 && !(selected.tests || []).some((test) => !testSearch.trim() || `${test.name || ''} ${test.category || ''}`.toLowerCase().includes(testSearch.trim().toLowerCase())) ? (
                <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
                  action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setTestSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
              ) : null}
              {(selected.tests || []).length === 0 ? (
                <EmptyArt kind="chart" title={t('lab.noTests')} />
              ) : (
                (selected.tests || [])
                  .filter((test) => !testSearch.trim() || `${test.name || ''} ${test.category || ''}`.toLowerCase().includes(testSearch.trim().toLowerCase()))
                  .sort((a, b) => testSort === 'price'
                    ? safeNumber(a.price, Number.MAX_SAFE_INTEGER) - safeNumber(b.price, Number.MAX_SAFE_INTEGER)
                    : String(a.name || '').localeCompare(String(b.name || '')))
                  .map((test) => (
                  <article
                    key={test.id}
                    className="flex flex-col gap-4 p-card p-4 sm:flex-row sm:items-center sm:p-5"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <h3 className="flex items-center gap-2.5 text-lg font-semibold text-sw-forest">
                        <span
                          aria-hidden
                          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest"
                        >
                          <Droplet className="size-5" />
                        </span>
                        {test.name}
                      </h3>
                      {test.description && (
                        <p className="line-clamp-2 text-base leading-relaxed text-sw-muted">
                          {test.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <Sticker tone="sage">
                          <span className="capitalize">{test.category}</span>
                        </Sticker>
                        {test.sampleType && (
                          <Sticker>
                            {t('lab.sampleType')}: {test.sampleType}
                          </Sticker>
                        )}
                        {test.reportTime && (
                          <Sticker>
                            <Clock aria-hidden />
                            {t('lab.reportTime')}: {test.reportTime}
                          </Sticker>
                        )}
                        <Sticker tone={test.fastingRequired ? 'white' : 'sage'}>
                          {test.fastingRequired
                            ? t('lab.fastingRequired')
                            : t('lab.fastingNotRequired')}
                        </Sticker>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <div className="sm:text-end">
                        <p className="text-sm text-sw-muted">{t('lab.price')}</p>
                        <p className="text-xl font-semibold tabular-nums text-sw-forest">
                          <Currency amount={test.price} />
                        </p>
                      </div>
                      <ArrowButton
                        onClick={() => bookTest(selected, test)}
                        aria-label={`${t('lab.bookTest')} ${test.name}`}
                      >
                        {t('lab.bookTest')}
                      </ArrowButton>
                    </div>
                  </article>
                ))
              )}
            </div>
          ) : (
            <EmptyArt kind="chart" title={t('pat.labNotFound')} />
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('common.close')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
