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
  Users, Calendar, Pill, ShieldOff,
} from 'lucide-react'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import {
  fmtDate, initials, PageHead, RefreshPill, relTimeLabel, RxItemsLedger,
  SearchField, StatusPill, useInFlightGuard,
} from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { ProgressRing } from '@/components/design/progress-ring'
import { RichRow } from '@/components/design/rich-row'
import { EmptyArt } from '@/components/design/empty-art'
import { Timeline } from '@/components/design/timeline'
import { SectionCard } from '@/components/design/section-card'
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
  notes: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
  patient?: { id: string; dob?: string | null; gender?: string | null; user?: { name: string; phone?: string | null } | null } | null
}

interface AppointmentRow {
  id: string
  scheduledAt: string
  status: string
  patient?: { id: string; dob?: string | null; gender?: string | null; user?: { name: string; phone?: string | null } | null } | null
}

interface GrantedConsent {
  id: string
  patientId: string
  patientName: string
  scope: string
  grantedAt: string
  expiresAt: string | null
}

interface PatientAgg {
  patientId: string
  name: string
  age: number | null
  gender: string | null
  phoneLast4: string
  rxCount: number
  visitCount: number
  lastRxAt: string
  lastVisitAt: string | null
  meds: string[]
  medTotal: number
  prescriptions: Prescription[]
  consent?: GrantedConsent | null
}

function ageOf(dob?: string | null): number | null {
  if (!dob) return null
  const t = +new Date(dob)
  const age = Number.isFinite(t) ? Math.floor((Date.now() - t) / 31557600000) : null
  return age != null && age >= 0 && age <= 130 ? age : null
}

export function DocPatients() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [grantedConsents, setGrantedConsents] = React.useState<GrantedConsent[]>([])
  const [appointments, setAppointments] = React.useState<AppointmentRow[]>([])
  const [consentError, setConsentError] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<PatientAgg | null>(null)
  const [partialError, setPartialError] = React.useState(false)
  const guard = useInFlightGuard()

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setLoading((prev) => prev)
    setError(null)
    setRefreshing(true)
    try {
      const [rxRes, consRes, apptRes] = await Promise.allSettled([
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ items: GrantedConsent[] }>('/consents/granted'),
        api.get<{ items: AppointmentRow[] }>('/appointments'),
      ])
      if (rxRes.status === 'rejected' && apptRes.status === 'rejected') throw rxRes.reason
      setPartialError(rxRes.status === 'rejected' || apptRes.status === 'rejected')
      if (rxRes.status === 'fulfilled') setPrescriptions((rxRes.value.items || []).filter(Boolean))
      if (apptRes.status === 'fulfilled') setAppointments((apptRes.value.items || []).filter(Boolean))
      // Consent load failure must never read as "no consent" (#88).
      if (consRes.status === 'fulfilled') { setGrantedConsents((consRes.value.items || []).filter(Boolean)); setConsentError(false) }
      else setConsentError(true)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      guard.release('load')
      setLoading(false)
      setRefreshing(false)
    }
  }, [guard])

  React.useEffect(() => { load() }, [load])

  const patients: PatientAgg[] = React.useMemo(() => {
    const consentMap = new Map(grantedConsents.map((c) => [c.patientId, c]))
    const map = new Map<string, PatientAgg>()
    const allMeds = new Map<string, Set<string>>()
    const ensure = (pid: string, pat: any, at: string): PatientAgg => {
      let row = map.get(pid)
      if (!row) {
        row = {
          patientId: pid,
          name: pat?.user?.name || '',
          age: ageOf(pat?.dob),
          gender: pat?.gender || null,
          phoneLast4: (pat?.user?.phone || '').replace(/\D/g, '').slice(-4),
          rxCount: 0, visitCount: 0,
          lastRxAt: at, lastVisitAt: null,
          meds: [], medTotal: 0, prescriptions: [],
          consent: consentMap.get(pid) || null,
        }
        map.set(pid, row)
        allMeds.set(pid, new Set())
      }
      return row
    }
    for (const p of prescriptions) {
      const pid = p.patient?.id
      if (!pid) continue
      const row = ensure(pid, p.patient, p.issuedAt || p.createdAt)
      row.rxCount += 1
      if (new Date(p.issuedAt || p.createdAt) > new Date(row.lastRxAt)) row.lastRxAt = p.issuedAt || p.createdAt
      row.prescriptions.push(p)
      for (const it of p.items || []) {
        if (it?.medicineName && !allMeds.get(pid)!.has(it.medicineName)) {
          allMeds.get(pid)!.add(it.medicineName)
          if (row.meds.length < 6) row.meds.push(it.medicineName)
        }
      }
      row.medTotal = allMeds.get(pid)!.size
    }
    // Appointment-only patients belong in the list too (#87).
    for (const a of appointments) {
      const pid = a.patient?.id
      if (!pid) continue
      const row = ensure(pid, a.patient, a.scheduledAt)
      row.visitCount += 1
      if (!row.lastVisitAt || new Date(a.scheduledAt) > new Date(row.lastVisitAt)) row.lastVisitAt = a.scheduledAt
    }
    return Array.from(map.values()).sort(
      (a, b) => +new Date(b.lastVisitAt || b.lastRxAt) - +new Date(a.lastVisitAt || a.lastRxAt),
    )
  }, [prescriptions, appointments, grantedConsents])

  const filtered = patients.filter((p) => { const q = search.trim().toLowerCase(); return !q || p.name.toLowerCase().includes(q) || p.phoneLast4.includes(q) || p.meds.some((m) => m.toLowerCase().includes(q)) })

  const openDetail = (p: PatientAgg) => {
    setSelected(p)
    setDetailOpen(true)
  }

  // Count consent stats
  const consentCount = patients.filter((p) => p.consent).length
  const noConsentCount = patients.length - consentCount
  const recentCount = patients.filter((p) => {
    const d = new Date(p.lastRxAt)
    const days = (Date.now() - d.getTime()) / 86400000
    return days <= 30
  }).length


  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-4">
      <PageHead
        eyebrow={t('pro3.doc.patients.eyebrow')}
        title={t('pro3.doc.patients.title')}
        accent={t('pro3.doc.patients.accent')}
        sub={t('pro3.doc.patients.sub')}
      >
        <RefreshPill onClick={load} label={t('common.refresh')} busy={loading || refreshing} />
        <ArrowButton size="sm" className="font-bold" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
          {t('doc.createRx')}
        </ArrowButton>
      </PageHead>

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder={t('pro3.doc.patients.searchPlaceholder')}
        ariaLabel={t('pro3.doc.patients.searchLabel')}
      />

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
          kind={search ? 'search' : 'heart'}
          title={search ? t('pro3.doc.patients.noMatchTitle') : t('pro3.doc.patients.emptyTitle')}
          sub={search ? t('pro3.doc.patients.noMatchBody') : t('pro3.doc.patients.emptyBody')}
          action={
            search ? (
              <button type="button" onClick={() => setSearch('')} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">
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
        <>
          <section aria-label={t('pro3.doc.patients.countsLabel')} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatHero label={t('pro3.doc.patients.total')} value={patients.length} sub={t('pro3.doc.patients.withConsent') + ': ' + consentCount} tone="forest" icon={<Users className="size-5" aria-hidden />} />
            <StatHero label={t('pro3.doc.patients.rxIssued')} value={prescriptions.length} sub={t('pro3.doc.patients.avgRx') + ' ' + (prescriptions.length / Math.max(1, patients.length)).toFixed(1)} tone="mint" icon={<Pill className="size-5" aria-hidden />} />
            <SectionCard title={t('pro3.doc.patients.withConsent')} eyebrow={t('pro3.doc.patients.ofTotal', { total: patients.length })}>
              <div className="flex items-center gap-4">
                <ProgressRing value={patients.length ? Math.round((consentCount / patients.length) * 100) : 0} label={`${consentCount}/${patients.length}`} sub={t('consent.hasConsent')} />
                <p className="min-w-0 text-base leading-relaxed text-sw-muted">{t('v6.doc.patients.consentSub')}</p>
              </div>
            </SectionCard>
            <StatHero label={t('pro3.doc.patients.recentActivity')} value={recentCount} sub={t('pro3.doc.patients.last30Days')} tone="cream" icon={<Calendar className="size-5" aria-hidden />} />
          </section>

          {partialError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-5 py-4">
              <p className="text-base font-semibold text-destructive">{t('fix3.partialLoad')}</p>
              <button type="button" onClick={load} disabled={refreshing} aria-busy={refreshing || undefined} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">{t('common.retry')}</button>
            </div>
          )}
          {consentError && (
            <p className="flex items-start gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-5 py-4 text-base font-semibold leading-relaxed text-destructive" role="alert">
              <ShieldOff className="mt-0.5 size-5 shrink-0" aria-hidden />
              <span className="flex-1">{t('fix3.consentUnknown')}</span><button type="button" onClick={load} disabled={refreshing} className="inline-flex min-h-12 shrink-0 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">{t('common.retry')}</button>
            </p>
          )}
          {!consentError && noConsentCount > 0 && (
            <p className="flex items-start gap-3 rounded-card bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-ink" role="note">
              <ShieldOff className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
              <span>{t.plural('pro3.doc.patients.noConsentNote', noConsentCount)}</span>
            </p>
          )}

          <div className="grid gap-2 xl:grid-cols-2">
            {filtered.map((p) => (
              <RichRow
                key={p.patientId}
                avatarText={initials(p.name) || '?'}
                title={p.name || t('pro3.doc.common.unknown')}
                sub={`${[
                  p.age != null ? t('fix3.ageGender', { age: p.age, gender: p.gender || '—' }) : null,
                  p.phoneLast4 ? `••••${p.phoneLast4}` : null,
                  t(p.rxCount === 1 ? 'pro3.doc.patients.rxCountOne' : 'pro3.doc.patients.rxCountMany', { count: p.rxCount }),
                  p.meds.length ? p.meds.join(', ') + (p.medTotal > p.meds.length ? ` ${t('fix3.medsMore', { n: p.medTotal - p.meds.length })}` : '') : null,
                ].filter(Boolean).join(' · ')}`}
                meta={`${p.lastVisitAt ? t('fix3.lastVisit', { date: fmtDate(p.lastVisitAt) }) : `${t('pro3.doc.patients.lastRx')} ${relTimeLabel(p.lastRxAt, t)}`}${p.consent ? ` · ${t('pro3.doc.patients.scope')} ${t(`consent.scope.${p.consent.scope}`)}` : ''}`}
                status={consentError ? t('fix3.consentUnknown') : p.consent ? t('consent.hasConsent') : t('consent.noConsent')}
                statusTone={p.consent ? 'ok' : 'warn'}
                chevron
                onClick={() => openDetail(p)}
              />
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="ph-sec ph-dialog max-h-[85dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <Eyebrow className="text-sm font-bold">{t('pro3.doc.patients.eyebrow')}</Eyebrow>
            <DialogTitle className="flex items-center gap-3 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <span
                aria-hidden
                className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-bold text-sw-forest"
              >
                {selected ? initials(selected.name) : '?'}
              </span>
              {selected?.name || t('pro3.doc.common.unknown')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {t(
                (selected?.prescriptions.length || 0) === 1
                  ? 'pro3.doc.patients.detailDescOne'
                  : 'pro3.doc.patients.detailDescMany',
                { count: selected?.prescriptions.length || 0 },
              )}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-4">
              <Timeline
                steps={[...selected.prescriptions]
                  .sort((a, b) => +new Date(b.issuedAt || b.createdAt) - +new Date(a.issuedAt || a.createdAt))
                  .slice(0, 6)
                  .map((p, i) => ({
                    label: (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly'),
                    sub: `${fmtDate(p.issuedAt || p.createdAt)} · ${t(`rx.status.${p.status}`) || p.status}`,
                    state: i === 0 ? 'current' : 'done',
                  }))}
              />
              {selected.prescriptions.map((p) => {
                const itemsCount = (p.items || []).length
                const firstMed = (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly')
                return (
                  <article
                    key={p.id}
                    className="space-y-3 rounded-card border border-sw-hairline p-4 sm:p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="flex items-center gap-2 text-lg font-bold text-sw-forest">
                          <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden />
                          <span className="truncate">{firstMed}</span>
                        </h3>
                        <p className="mt-1 text-base text-sw-muted">
                          {t.plural('pro3.doc.patients.issuedLine', itemsCount, {
                            date: p.issuedAt
                              ? fmtDate(p.issuedAt)
                              : fmtDate(p.createdAt),
                          })}
                        </p>
                      </div>
                      <StatusPill
                        status={p.status}
                        label={t(`rx.status.${p.status}`) || p.status}
                      />
                    </div>

                    {p.notes && (
                      <p className="rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-ink">
                        <span className="font-semibold text-sw-forest">
                          {t('rx.notes')}:{' '}
                        </span>
                        {p.notes}
                      </p>
                    )}

                    {itemsCount > 0 && (
                      <RxItemsLedger
                        items={p.items || []}
                        labels={{
                          medicine: t('pro3.doc.rx.medicine'),
                          dosage: t('pro3.doc.rx.dosage'),
                          duration: t('pro3.doc.rx.duration'),
                          qty: t('pro3.doc.rx.qty'),
                        }}
                      />
                    )}
                  </article>
                )
              })}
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
