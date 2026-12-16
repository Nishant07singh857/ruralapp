'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  FileText, ChevronRight, User, Pill, Clock, Calendar, ArrowUpRight,
} from 'lucide-react'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import {
  focusRing, PageHead, RefreshPill, RxItemsLedger, SearchField, StatusPill,
} from './shared'

interface RxItem {
  id?: string
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

interface Prescription {
  id: string
  status: string
  doctorName: string | null
  notes: string | null
  documentUrl: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
  patient?: { id: string; user?: { name: string } | null } | null
  doctor?: { id: string; specialty: string | null; user?: { name: string } | null } | null
}

type Filter = 'all' | 'verified' | 'rejected' | 'pending'

export function DocPrescriptions() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const session = useAppStore((s) => s.session)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<Filter>('all')
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Prescription | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Prescription[] }>('/prescriptions')
      setPrescriptions(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  // If arrived with viewParams.id, open that prescription detail
  React.useEffect(() => {
    if (viewParams.id && prescriptions.length > 0) {
      const match = prescriptions.find((p) => p.id === viewParams.id)
      if (match) {
        setSelected(match)
        setDetailOpen(true)
      }
    }
  }, [viewParams.id, prescriptions])

  const filtered = prescriptions.filter((p) => {
    if (filter === 'verified' && p.status !== 'VERIFIED') return false
    if (filter === 'rejected' && p.status !== 'REJECTED') return false
    if (filter === 'pending' && p.status !== 'UPLOADED') return false
    if (search.trim()) {
      const q = search.toLowerCase()
      const name = p.patient?.user?.name || ''
      const meds = (p.items || []).map((i) => i.medicineName).join(' ').toLowerCase()
      if (!name.toLowerCase().includes(q) && !meds.includes(q)) return false
    }
    return true
  })

  const openDetail = (p: Prescription) => {
    setSelected(p)
    setDetailOpen(true)
  }

  const isFiltering = Boolean(search) || filter !== 'all'

  return (
    <div className="space-y-4 pb-4 text-sw-ink">
      <PageHead
        eyebrow={t('pro3.doc.rx.eyebrow')}
        title={t('pro3.doc.rx.title')}
        accent={t('pro3.doc.rx.accent')}
        sub={t('pro3.doc.rx.sub')}
      >
        <RefreshPill onClick={load} label={t('common.refresh')} />
        <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
          {t('doc.createRx')}
        </ArrowButton>
      </PageHead>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList className="flex h-auto w-full flex-wrap gap-2 overflow-visible border-0 bg-transparent p-0 shadow-none sm:w-fit">
            {(
              [
                ['all', t('appt.all')],
                ['verified', t('rx.status.VERIFIED')],
                ['pending', t('pro3.doc.rx.filterPending')],
                ['rejected', t('rx.status.REJECTED')],
              ] as const
            ).map(([value, label]) => (
              <TabsTrigger
                key={value}
                value={value}
                className="min-h-12 flex-1 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold data-[state=active]:border-sw-forest data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream min-[600px]:px-5 sm:flex-none"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t('pro3.doc.rx.searchPlaceholder')}
          ariaLabel={t('pro3.doc.rx.searchLabel')}
          className="flex-1"
        />
      </div>

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton size="sm" className="font-extrabold" onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <DesignEmptyState
          icon={<FileText />}
          title={isFiltering ? t('pro3.doc.rx.noMatchTitle') : t('pro3.doc.rx.emptyTitle')}
          description={isFiltering ? t('pro3.doc.rx.noMatchBody') : t('pro3.doc.rx.emptyBody')}
          action={
            isFiltering ? undefined : (
              <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')}>
                {t('doc.createRx')}
              </ArrowButton>
            )
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((p) => {
            const itemsCount = (p.items || []).length
            const firstMed = (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly')
            const itemsSummary = itemsCount > 1
              ? t('pro3.doc.rx.moreSummary', { first: firstMed, count: itemsCount - 1 })
              : firstMed
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => openDetail(p)}
                className={`group rounded-[22px] border border-sw-hairline bg-sw-card p-5 text-start transition-[color,background-color,transform,box-shadow] motion-safe:active:scale-[0.98] hover:bg-sw-sage hover:shadow-[0_12px_32px_-16px_rgb(11_61_42/0.25)] motion-safe:hover:-translate-y-0.5 sm:p-6 ${focusRing}`}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-lg font-bold text-sw-forest">
                    <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden />
                    <span className="truncate">{itemsSummary}</span>
                  </span>
                  <StatusPill
                    status={p.status}
                    label={t(`rx.status.${p.status}`) || p.status}
                  />
                </span>

                <span className="mt-2 flex items-center gap-1.5 text-base text-sw-muted">
                  <User className="size-5 shrink-0 text-sw-olive" aria-hidden />
                  <span className="truncate">
                    {p.patient?.user?.name || t('pro3.doc.common.patientFallback')} •{' '}
                    {t('pro3.doc.rx.byDoctor', {
                      name: p.doctorName || session?.name || t('pro3.doc.common.you'),
                    })}
                  </span>
                </span>

                <span className="mt-2 line-clamp-1 block text-base text-sw-ink">
                  {(p.items || []).map((i) => i.medicineName).join(', ') || t('pro3.doc.rx.noItems')}
                </span>

                <span className="mt-4 flex flex-wrap items-center gap-2 border-t border-sw-hairline pt-4">
                  <span className="inline-flex items-center gap-1.5 text-base text-sw-muted">
                    <Calendar className="size-5 text-sw-olive" aria-hidden />
                    {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : new Date(p.createdAt).toLocaleDateString()}
                  </span>
                  {itemsCount > 0 && (
                    <Sticker tone="sage">
                      {t(
                        itemsCount === 1
                          ? 'pro3.doc.common.itemCountOne'
                          : 'pro3.doc.common.itemCountMany',
                        { count: itemsCount },
                      )}
                    </Sticker>
                  )}
                  {p.documentUrl && (
                    <Sticker tone="sage">{t('pro3.doc.rx.documentAttached')}</Sticker>
                  )}
                  <span
                    aria-hidden
                    className="ms-auto flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out group-hover:bg-sw-lime"
                  >
                    <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-[22px] border-sw-hairline bg-sw-card pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-2xl">
          <DialogHeader>
            <Eyebrow className="text-[13px] font-extrabold">{t('pro3.doc.rx.eyebrow')}</Eyebrow>
            <DialogTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <FileText className="size-6 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.doc.rx.detailTitle')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {selected?.issuedAt
                ? t('pro3.doc.rx.detailDescIssued', {
                    date: new Date(selected.issuedAt).toLocaleDateString(),
                    name: selected?.patient?.user?.name || t('pro3.doc.appt.patientLower'),
                  })
                : t('pro3.doc.rx.detailDescCreated', {
                    date: selected ? new Date(selected.createdAt).toLocaleDateString() : '',
                  })}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusPill
                  status={selected.status}
                  label={t(`rx.status.${selected.status}`) || selected.status}
                />
                <span className="inline-flex items-center gap-1.5 text-base text-sw-muted">
                  <Clock className="size-5 text-sw-olive" aria-hidden />
                  {selected.issuedAt
                    ? t('pro3.doc.rx.issuedOn', {
                        date: new Date(selected.issuedAt).toLocaleDateString(),
                      })
                    : t('pro3.doc.rx.notIssuedYet')}
                </span>
              </div>

              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-[20px] border border-sw-hairline bg-sw-card px-4 py-3">
                  <dt className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                    {t('pro3.doc.common.patientFallback')}
                  </dt>
                  <dd className="mt-1 flex items-center gap-1.5 text-base font-semibold text-sw-forest">
                    <User className="size-5 shrink-0 text-sw-olive" aria-hidden />
                    {selected.patient?.user?.name || t('pro3.doc.common.unknown')}
                  </dd>
                </div>
                <div className="rounded-[20px] border border-sw-hairline bg-sw-card px-4 py-3">
                  <dt className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                    {t('pro3.doc.rx.issuedBy')}
                  </dt>
                  <dd className="mt-1 text-base font-semibold text-sw-forest">
                    {selected.doctorName || session?.name || t('pro3.doc.common.you')}
                    {selected.doctor?.specialty && (
                      <span className="font-normal text-sw-muted">
                        {' '}• {selected.doctor.specialty}
                      </span>
                    )}
                  </dd>
                </div>
              </dl>

              {selected.documentUrl && (
                <a
                  href={selected.documentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`flex min-h-12 items-center justify-between gap-2 rounded-full border border-dashed border-sw-olive/60 px-5 text-base font-semibold text-sw-forest transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-sw-sage ${focusRing}`}
                >
                  {t('pro3.doc.rx.viewDocument')}
                  <ChevronRight className="size-5 shrink-0 rtl:-scale-x-100" aria-hidden />
                </a>
              )}

              {selected.notes && (
                <div>
                  <p className="text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{t('rx.notes')}</p>
                  <p className="mt-1 text-base leading-relaxed text-sw-ink">{selected.notes}</p>
                </div>
              )}

              <div>
                <p className="mb-2 flex items-center gap-1.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                  <Pill className="size-4 text-sw-olive" aria-hidden />
                  {t('rx.items')}
                </p>
                {(selected.items || []).length === 0 ? (
                  <p className="rounded-[20px] border border-sw-hairline bg-sw-card px-4 py-3 text-base text-sw-muted">
                    {t('pro3.doc.rx.documentOnlyBody')}
                  </p>
                ) : (
                  <RxItemsLedger
                    items={selected.items || []}
                    labels={{
                      medicine: t('pro3.doc.rx.medicine'),
                      dosage: t('pro3.doc.rx.dosage'),
                      frequency: t('pro3.doc.rx.frequency'),
                      duration: t('pro3.doc.rx.duration'),
                      qty: t('pro3.doc.rx.qty'),
                    }}
                  />
                )}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" size="sm" className="min-h-12 w-full sm:w-auto" onClick={() => setDetailOpen(false)}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
