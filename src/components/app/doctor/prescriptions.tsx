'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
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
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import {
  fmtDate, focusRing, PageHead, PrescriptionPaper, RefreshPill, relTimeLabel, riseClass, SearchField, StatusPill, dateLocale, useInFlightGuard } from './shared'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'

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
  patient?: { id: string; dob?: string | null; gender?: string | null; user?: { name: string } | null } | null
  doctor?: { id: string; specialty: string | null; registrationNumber?: string | null; licenceNumber?: string | null; user?: { name: string } | null } | null
}

type Filter = 'all' | 'verified' | 'rejected' | 'pending' | 'other'

export function DocPrescriptions() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const session = useAppStore((s) => s.session)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<Filter>('all')
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Prescription | null>(null)
  const [sort, setSort] = React.useState<'newest' | 'oldest' | 'name'>('newest')
  const guard = useInFlightGuard()

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setError(null)
    setRefreshing(true)
    try {
      const data = await api.get<{ items: Prescription[] }>('/prescriptions')
      setPrescriptions((data.items || []).filter(Boolean))
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      guard.release('load')
      setLoading(false)
      setRefreshing(false)
    }
  }, [guard])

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
    if (filter === 'other' && ['VERIFIED', 'REJECTED', 'UPLOADED'].includes(p.status)) return false
    if (search.trim()) {
      const q = search.toLowerCase()
      const name = p.patient?.user?.name || ''
      const meds = (p.items || []).map((i) => i?.medicineName || '').join(' ').toLowerCase()
      if (!name.toLowerCase().includes(q) && !meds.includes(q)) return false
    }
    return true
  })

  const openDetail = (p: Prescription) => {
    setSelected(p)
    setDetailOpen(true)
  }

  const sorted = [...filtered].sort((a, b) =>
    sort === 'name'
      ? (a.patient?.user?.name || '').localeCompare(b.patient?.user?.name || '')
      : sort === 'oldest'
        ? +new Date(a.issuedAt || a.createdAt) - +new Date(b.issuedAt || b.createdAt)
        : +new Date(b.issuedAt || b.createdAt) - +new Date(a.issuedAt || a.createdAt))
  const isFiltering = Boolean(search) || filter !== 'all'

  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-4">
      <PageHead
        eyebrow={t('pro3.doc.rx.eyebrow')}
        title={t('pro3.doc.rx.title')}
        accent={t('pro3.doc.rx.accent')}
        sub={t('pro3.doc.rx.sub')}
      >
        <RefreshPill onClick={load} label={t('common.refresh')} busy={loading || refreshing} />
        <ArrowButton size="sm" className="font-bold" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
          {t('doc.createRx')}
        </ArrowButton>
      </PageHead>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <Segmented
          options={[
            { value: 'all', label: t('appt.all'), badge: prescriptions.length },
            { value: 'verified', label: t('rx.status.VERIFIED'), badge: prescriptions.filter((p) => p.status === 'VERIFIED').length },
            { value: 'pending', label: t('pro3.doc.rx.filterPending'), badge: prescriptions.filter((p) => p.status === 'UPLOADED').length },
            { value: 'rejected', label: t('rx.status.REJECTED'), badge: prescriptions.filter((p) => p.status === 'REJECTED').length },
            { value: 'other', label: t('fix3.rxOther'), badge: prescriptions.filter((p) => !['VERIFIED', 'REJECTED', 'UPLOADED'].includes(p.status)).length },
          ]}
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
        />
        <SearchField
          value={search}
          onChange={setSearch}
          placeholder={t('pro3.doc.rx.searchPlaceholder')}
          ariaLabel={t('pro3.doc.rx.searchLabel')}
          className="flex-1"
        />
        <label className="flex items-center gap-2 text-base font-bold text-sw-forest">
          {t('pat.sortBy')}
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="min-h-12 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            <option value="newest">{t('pharmv6.customers.sortRecent')}</option>
            <option value="oldest">{t('pro.sort.oldest')}</option>
            <option value="name">{t('profile.name')}</option>
          </select>
        </label>
      </div>

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton size="sm" className="font-bold" onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind={isFiltering ? 'search' : 'pill'}
          title={isFiltering ? t('pro3.doc.rx.noMatchTitle') : t('pro3.doc.rx.emptyTitle')}
          sub={isFiltering ? t('pro3.doc.rx.noMatchBody') : t('pro3.doc.rx.emptyBody')}
          action={
            isFiltering ? (
              <button type="button" onClick={() => { setSearch(''); setFilter('all') }} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">
                {t('v6.doc.common.clearSearch')}
              </button>
            ) : (
              <ArrowButton size="sm" className="font-bold" onClick={() => setView('doc-create-rx')}>
                {t('doc.createRx')}
              </ArrowButton>
            )
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {sorted.map((p) => {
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
                className={`group relative overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card p-5 text-start transition-[color,background-color,transform,box-shadow] motion-safe:active:scale-[0.98] hover:shadow-[0_20px_40px_-20px_rgb(11_61_42/0.35)] motion-safe:hover:-translate-y-0.5 sm:p-6 ${riseClass} ${focusRing}`}
              >
                <span aria-hidden className="pointer-events-none absolute -bottom-4 -end-1 select-none text-[64px] font-bold leading-none text-sw-mint">℞</span>
                <span className="relative flex items-start justify-between gap-2">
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
                  {(p.items || []).map((i) => i?.medicineName).filter(Boolean).join(', ') || t('pro3.doc.rx.noItems')}
                </span>

                <span className="mt-4 flex flex-wrap items-center gap-2 border-t border-sw-hairline pt-4">
                  <span className="inline-flex items-center gap-1.5 text-base text-sw-muted">
                    <Calendar className="size-5 text-sw-olive" aria-hidden />
                    {relTimeLabel(p.issuedAt || p.createdAt, t)} · {p.issuedAt ? fmtDate(p.issuedAt) : fmtDate(p.createdAt)}
                  </span>
                  {itemsCount > 0 && (
                    <Sticker tone="cream">
                      {t(
                        itemsCount === 1
                          ? 'pro3.doc.common.itemCountOne'
                          : 'pro3.doc.common.itemCountMany',
                        { count: itemsCount },
                      )}
                    </Sticker>
                  )}
                  {p.documentUrl && (
                    <Sticker tone="cream">{t('pro3.doc.rx.documentAttached')}</Sticker>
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
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[85dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <Eyebrow className="text-sm font-bold">{t('pro3.doc.rx.eyebrow')}</Eyebrow>
            <DialogTitle className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <FileText className="size-6 shrink-0 text-sw-olive" aria-hidden />
              {t('pro3.doc.rx.detailTitle')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {selected?.issuedAt
                ? t('pro3.doc.rx.detailDescIssued', {
                    date: fmtDate(selected.issuedAt),
                    name: selected?.patient?.user?.name || t('pro3.doc.appt.patientLower'),
                  })
                : t('pro3.doc.rx.detailDescCreated', {
                    date: selected ? fmtDate(selected.createdAt) : '',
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
                        date: fmtDate(selected.issuedAt),
                      })
                    : t('pro3.doc.rx.notIssuedYet')}
                </span>
              </div>

              <PrescriptionPaper
                doctorName={selected.doctorName || session?.name || t('pro3.doc.common.you')}
                doctorSub={[
                  selected.doctor?.specialty,
                  (selected.doctor?.registrationNumber || selected.doctor?.licenceNumber)
                    ? t('fix3.regNo', { n: selected.doctor?.registrationNumber || selected.doctor?.licenceNumber || '' })
                    : null,
                ].filter(Boolean).join(' · ') || undefined}
                patientName={selected.patient?.user?.name || t('pro3.doc.common.unknown')}
                patientSub={selected.patient?.dob ? t('fix3.ageGender', {
                  age: (() => { const a = Math.floor((Date.now() - +new Date(selected.patient.dob)) / 31557600000); return Number.isFinite(a) && a >= 0 && a <= 130 ? a : 0 })(),
                  gender: selected.patient.gender || '—',
                }) : undefined}
                dateLabel={fmtDate(selected.issuedAt || selected.createdAt)}
                items={selected.items || []}
                notes={selected.notes || undefined}
                labels={{
                  patient: t('pro3.doc.common.patientFallback'),
                  date: t('v6.doc.rx.paperDate'),
                  qty: t('pro3.doc.rx.qty'),
                  notes: t('rx.notes'),
                  signature: t('v6.doc.rx.signature'),
                }}
                emptyLine={t('pro3.doc.rx.documentOnlyBody')}
              />
              <dl className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-card border border-sw-hairline bg-sw-card px-4 py-3">
                  <dt className="text-sm font-bold text-sw-muted">
                    {t('pro3.doc.common.patientFallback')}
                  </dt>
                  <dd className="mt-1 flex items-center gap-1.5 text-base font-semibold text-sw-forest">
                    <User className="size-5 shrink-0 text-sw-olive" aria-hidden />
                    {selected.patient?.user?.name || t('pro3.doc.common.unknown')}
                  </dd>
                </div>
                <div className="rounded-card border border-sw-hairline bg-sw-card px-4 py-3">
                  <dt className="text-sm font-bold text-sw-muted">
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

            </div>
          )}

          <DialogFooter className="flex-wrap gap-2">
            <Button
              variant="outline" size="sm" className="min-h-12"
              onClick={() => {
                if (!selected) return
                const lines = [
                  selected.doctorName || session?.name || '',
                  (selected.doctor?.registrationNumber || selected.doctor?.licenceNumber)
                    ? t('fix3.regNo', { n: selected.doctor?.registrationNumber || selected.doctor?.licenceNumber || '' }) : '',
                  `${t('pro3.doc.common.patientFallback')}: ${selected.patient?.user?.name || ''}`,
                  ...(selected.items || []).map((it, i) => `${i + 1}. ${it.medicineName} ${it.strength || ''} — ${[it.dosage, it.frequency, it.duration].filter(Boolean).join(' · ')}`),
                  selected.notes || '',
                ].filter(Boolean).join('\n')
                const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url; a.download = `prescription-${selected.id}.txt`; a.click()
                URL.revokeObjectURL(url)
              }}
            >
              {t('fix3.downloadRx')}
            </Button>
            <Button
              variant="outline" size="sm" className="min-h-12"
              onClick={async () => {
                if (!selected) return
                const text = (selected.items || []).map((it) => `${it.medicineName} ${it.strength || ''} ${it.frequency || ''} ${it.duration || ''}`).join('\n')
                try {
                  if (navigator.share) await navigator.share({ title: t('pro3.doc.rx.detailTitle'), text })
                  else { await navigator.clipboard?.writeText(text); toast.success(t('fix3.copied')) }
                } catch {}
              }}
            >
              {t('fix3.shareRx')}
            </Button>
            <Button variant="outline" size="sm" className="min-h-12 w-full sm:w-auto" onClick={() => setDetailOpen(false)}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
