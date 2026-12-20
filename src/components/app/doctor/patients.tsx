'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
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
  SearchField, StatusPill,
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
  patient?: { id: string; user?: { name: string } | null } | null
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
  rxCount: number
  lastRxAt: string
  meds: string[]
  prescriptions: Prescription[]
  consent?: GrantedConsent | null
}

function uniqueMeds(prescriptions: Prescription[]): string[] {
  const set = new Set<string>()
  for (const p of prescriptions) {
    for (const it of p.items || []) {
      if (it.medicineName) set.add(it.medicineName)
    }
  }
  return Array.from(set).slice(0, 6)
}

export function DocPatients() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [grantedConsents, setGrantedConsents] = React.useState<GrantedConsent[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<PatientAgg | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [rxRes, consRes] = await Promise.all([
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ items: GrantedConsent[] }>('/consents/granted').catch(() => ({ items: [] })),
      ])
      setPrescriptions(rxRes.items || [])
      setGrantedConsents((consRes as any).items || [])
    } catch (e: any) {
      setError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const patients: PatientAgg[] = React.useMemo(() => {
    const consentMap = new Map(grantedConsents.map((c) => [c.patientId, c]))
    const map = new Map<string, PatientAgg>()
    for (const p of prescriptions) {
      const pid = p.patient?.id
      if (!pid) continue
      const name = p.patient?.user?.name || ''
      const existing = map.get(pid)
      if (existing) {
        existing.rxCount += 1
        if (new Date(p.issuedAt || p.createdAt) > new Date(existing.lastRxAt)) {
          existing.lastRxAt = p.issuedAt || p.createdAt
        }
        existing.prescriptions.push(p)
        for (const m of uniqueMeds([p])) {
          if (!existing.meds.includes(m)) existing.meds.push(m)
        }
        existing.meds = existing.meds.slice(0, 6)
      } else {
        map.set(pid, {
          patientId: pid,
          name,
          rxCount: 1,
          lastRxAt: p.issuedAt || p.createdAt,
          meds: uniqueMeds([p]),
          prescriptions: [p],
          consent: consentMap.get(pid) || null,
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => new Date(b.lastRxAt).getTime() - new Date(a.lastRxAt).getTime())
  }, [prescriptions, grantedConsents])

  const filtered = patients.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()))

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
    <div className="space-y-4 pb-4 text-sw-ink">
      <PageHead
        eyebrow={t('pro3.doc.patients.eyebrow')}
        title={t('pro3.doc.patients.title')}
        accent={t('pro3.doc.patients.accent')}
        sub={t('pro3.doc.patients.sub')}
      >
        <RefreshPill onClick={load} label={t('common.refresh')} />
        <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')} aria-label={t('doc.createRx')}>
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
          action={<ArrowButton size="sm" className="font-extrabold" onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind={search ? 'search' : 'heart'}
          title={search ? t('pro3.doc.patients.noMatchTitle') : t('pro3.doc.patients.emptyTitle')}
          sub={search ? t('pro3.doc.patients.noMatchBody') : t('pro3.doc.patients.emptyBody')}
          action={
            search ? (
              <button type="button" onClick={() => setSearch('')} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-extrabold text-sw-forest hover:bg-sw-sage">
                {t('v6.doc.common.clearSearch')}
              </button>
            ) : (
              <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')}>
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

          {noConsentCount > 0 && (
            <p className="flex items-start gap-3 rounded-card bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-ink" role="note">
              <ShieldOff className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
              <span>{t('pro3.doc.patients.noConsentNote', { count: noConsentCount })}</span>
            </p>
          )}

          <div className="grid gap-2 xl:grid-cols-2">
            {filtered.map((p) => (
              <RichRow
                key={p.patientId}
                avatarText={initials(p.name) || '?'}
                title={p.name || t('pro3.doc.common.unknown')}
                sub={`${t(p.rxCount === 1 ? 'pro3.doc.patients.rxCountOne' : 'pro3.doc.patients.rxCountMany', { count: p.rxCount })}${p.meds.length ? ` · ${p.meds.join(', ')}` : ''}`}
                meta={`${t('pro3.doc.patients.lastRx')} ${relTimeLabel(p.lastRxAt, t)}${p.consent ? ` · ${t('pro3.doc.patients.scope')} ${t(`consent.scope.${p.consent.scope}`)}` : ''}`}
                status={p.consent ? t('consent.hasConsent') : t('consent.noConsent')}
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
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-card border-sw-hairline bg-sw-card pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-2xl">
          <DialogHeader>
            <Eyebrow className="text-sm font-extrabold">{t('pro3.doc.patients.eyebrow')}</Eyebrow>
            <DialogTitle className="flex items-center gap-3 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <span
                aria-hidden
                className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-extrabold text-sw-forest"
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
                          {t('pro3.doc.patients.issuedLine', {
                            date: p.issuedAt
                              ? fmtDate(p.issuedAt)
                              : fmtDate(p.createdAt),
                            count: itemsCount,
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
