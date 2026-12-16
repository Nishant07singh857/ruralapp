'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog'
import {
  FlaskConical, MapPin, Star, Clock, ShieldCheck, Home, Beaker, Droplet, FileText,
  ChevronRight, Award, ArrowUpRight,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'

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

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [labsRes, ordersRes] = await Promise.all([
        api.get<{ items: Lab[] }>('/labs?verifiedOnly=true'),
        api.get<{ items: LabOrder[] }>('/lab-orders').catch(() => ({ items: [] as LabOrder[] })),
      ])
      setLabs(labsRes.items || [])
      setOrders(ordersRes.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openLab = async (l: Lab) => {
    setOpen(true)
    setLoadingDetail(true)
    setSelected(null)
    try {
      const data = await api.get<{ lab: Lab; tests: LabTest[] }>(`/labs/${l.id}`)
      setSelected({ ...data.lab, tests: data.tests })
    } catch (e: any) {
      toast.error(e.message)
      setOpen(false)
    } finally {
      setLoadingDetail(false)
    }
  }

  const bookTest = (lab: Lab, test: LabTest) => {
    setOpen(false)
    setView('lab-booking', { labId: lab.id, testId: test.id })
  }

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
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
      <section className="rounded-[20px] bg-sw-forest p-6 text-sw-cream sm:p-8">
        <Eyebrow tone="lime">{t('lab.homeCollection')}</Eyebrow>
        <p className="mt-3 max-w-xl text-[1.625rem] font-medium leading-[1.2] tracking-tight">
          {t('pat3.labs.heroTitle')}
        </p>
        <p className="mt-2 max-w-xl text-base leading-relaxed text-sw-cream/85">
          {t('pat3.labs.heroBody')}
        </p>
        {labs.length > 0 && (
          <ArrowButton variant="lime" className="mt-6" onClick={() => openLab(labs[0])}>
            {t('home.bookLab')}
          </ArrowButton>
        )}
      </section>

      {labs.length === 0 ? (
        <DesignEmptyState
          icon={<FlaskConical />}
          title={t('pat.noLabsNearby')}
          description={t('pat2.labs.emptyBody')}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {labs.map((l) => (
            <article
              key={l.id}
              role="button"
              tabIndex={0}
              onClick={() => openLab(l)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openLab(l)}
              className="flex cursor-pointer flex-col gap-4 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-5 transition-[color,background-color,border-color,transform] hover:border-sw-olive/60 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none sm:p-6 motion-safe:active:scale-[0.99]"
            >
              <div className="flex items-start gap-4">
                <span
                  aria-hidden
                  className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest"
                >
                  <FlaskConical className="size-7" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg leading-snug font-semibold text-sw-forest">{l.name}</h2>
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
                    {l.distanceKm != null && (
                      <Sticker>
                        <span className="tabular-nums">{l.distanceKm} km</span>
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
                <span className="inline-flex items-center gap-1.5 font-semibold text-sw-forest">
                  <Star className="size-5 fill-sw-olive text-sw-olive" aria-hidden />
                  <span className="tabular-nums">{l.rating.toFixed(1)}</span>
                </span>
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
        {orders.length === 0 ? (
          <DesignEmptyState
            icon={<Beaker />}
            title={t('lab.empty')}
            description={t('pat.browseLabsMsg')}
          />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {orders.slice(0, 3).map((o) => (
              <article
                key={o.id}
                role="button"
                tabIndex={0}
                onClick={() => setView('lab-orders', { id: o.id })}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('lab-orders', { id: o.id })}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-[1.5rem] border border-sw-hairline bg-sw-card p-5 transition-[color,background-color,border-color,transform] hover:border-sw-olive/60 focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none motion-safe:active:scale-[0.99]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest"
                  >
                    <FileText className="size-6" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-semibold text-sw-forest">
                      {o.test.name}
                    </h3>
                    <p className="truncate text-sm text-sw-muted">
                      {o.orderCode} · {o.lab.name} ·{' '}
                      {new Date(o.scheduledAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge
                    status={o.status}
                    label={t(`lab.status.${o.status}`) || o.status.replace(/_/g, ' ')}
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
        <DialogContent className="max-h-[90dvh] overflow-y-auto rounded-[1.25rem] border-sw-hairline bg-sw-card sm:max-w-2xl">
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
                    ? ` · ${new Date(selected.nabl.validUntil).toLocaleDateString()}`
                    : ''}
                </Sticker>
              )}
              {selected.homeCollection ? (
                <span className="flex w-full items-start gap-2.5 rounded-[1.25rem] bg-sw-mint p-4 text-base text-sw-forest">
                  <Home className="mt-0.5 size-6 shrink-0" aria-hidden />
                  <span>
                    <span className="font-semibold">{t('lab.homeCollection')}</span>
                    <span className="block text-sw-muted">{t('lab.homeCollectionHint')}</span>
                  </span>
                </span>
              ) : (
                <span className="flex w-full items-start gap-2.5 rounded-[1.25rem] bg-sw-sage p-4 text-base text-sw-forest">
                  <MapPin className="mt-0.5 size-6 shrink-0 text-sw-olive" aria-hidden />
                  {t('pat.noHomeCollection')}
                </span>
              )}
            </div>
          )}

          {loadingDetail ? (
            <DesignLoadingState label={t('pat.loadingLab')} rows={4} />
          ) : selected ? (
            <div className="max-h-[60vh] space-y-3 overflow-y-auto pe-1">
              {(selected.tests || []).length === 0 ? (
                <DesignEmptyState icon={<Beaker />} title={t('lab.noTests')} />
              ) : (
                (selected.tests || []).map((test) => (
                  <article
                    key={test.id}
                    className="flex flex-col gap-4 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-4 sm:flex-row sm:items-center sm:p-5"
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
            <DesignEmptyState icon={<FlaskConical />} title={t('pat.labNotFound')} />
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
