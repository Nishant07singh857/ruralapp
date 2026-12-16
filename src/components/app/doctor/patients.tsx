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
  Users, Calendar, Pill, ShieldCheck, ShieldOff, ArrowUpRight,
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
  cardClass, focusRing, initials, PageHead, RefreshPill, RxItemsLedger,
  SearchField, StatusPill,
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
      setError(e.message)
      toast.error(e.message)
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

  const counts = [
    { label: t('pro3.doc.patients.total'), value: patients.length },
    { label: t('pro3.doc.patients.rxIssued'), value: prescriptions.length },
    {
      label: t('pro3.doc.patients.avgRx'),
      value: (prescriptions.length / Math.max(1, patients.length)).toFixed(1),
    },
    {
      label: t('pro3.doc.patients.recentActivity'),
      value: recentCount,
      caption: t('pro3.doc.patients.last30Days'),
    },
    {
      label: t('pro3.doc.patients.withConsent'),
      value: consentCount,
      caption: t('pro3.doc.patients.ofTotal', { total: patients.length }),
    },
  ]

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
        <DesignEmptyState
          icon={<Users />}
          title={search ? t('pro3.doc.patients.noMatchTitle') : t('pro3.doc.patients.emptyTitle')}
          description={search ? t('pro3.doc.patients.noMatchBody') : t('pro3.doc.patients.emptyBody')}
          action={
            search ? undefined : (
              <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')}>
                {t('doc.createRx')}
              </ArrowButton>
            )
          }
        />
      ) : (
        <>
          {/* Ledger counts strip */}
          <section aria-label={t('pro3.doc.patients.countsLabel')} className="overflow-hidden rounded-[22px] border border-sw-hairline bg-sw-card">
            <dl className="grid grid-cols-2 gap-px bg-sw-hairline sm:grid-cols-3 xl:grid-cols-5">
              {counts.map((c, i) => (
                <div key={c.label} className="min-w-0 bg-sw-card p-4">
                  <dd className={`font-extrabold leading-[1.15] tracking-[-0.02em] text-sw-forest tabular-nums ${i === 0 ? 'text-[36px]' : 'text-[28px]'}`}>
                    {c.value}
                    {c.caption ? (
                      <span className="ms-1.5 text-base font-normal text-sw-muted">{c.caption}</span>
                    ) : null}
                  </dd>
                  <dt className="mt-1 break-words text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">{c.label}</dt>
                </div>
              ))}
            </dl>
          </section>

          {noConsentCount > 0 && (
            <p className="flex items-start gap-3 rounded-[20px] bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-ink" role="note">
              <ShieldOff className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
              <span>{t('pro3.doc.patients.noConsentNote', { count: noConsentCount })}</span>
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => (
              <button
                key={p.patientId}
                type="button"
                onClick={() => openDetail(p)}
                className={`group rounded-[22px] border border-sw-hairline bg-sw-card p-5 text-start transition-[color,background-color,transform,box-shadow] motion-safe:active:scale-[0.98] hover:bg-sw-sage hover:shadow-[0_12px_32px_-16px_rgb(11_61_42/0.25)] motion-safe:hover:-translate-y-0.5 sm:p-6 ${focusRing}`}
              >
                <span className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-extrabold text-sw-forest"
                  >
                    {initials(p.name) || '?'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold text-sw-forest">
                      {p.name || t('pro3.doc.common.unknown')}
                    </span>
                    <span className="mt-0.5 block text-base text-sw-muted">
                      {t(
                        p.rxCount === 1
                          ? 'pro3.doc.patients.rxCountOne'
                          : 'pro3.doc.patients.rxCountMany',
                        { count: p.rxCount },
                      )}
                    </span>
                  </span>
                  {p.consent ? (
                    <Sticker tone="lime" title={t('consent.hasConsent')}>
                      <ShieldCheck aria-hidden />
                      {t('consent.hasConsent')}
                    </Sticker>
                  ) : (
                    <Sticker tone="sage" title={t('consent.noConsent')}>
                      <ShieldOff aria-hidden />
                      {t('consent.noConsent')}
                    </Sticker>
                  )}
                </span>

                <span className="mt-4 block">
                  <span className="flex items-center gap-1.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                    <Pill className="size-4 text-sw-olive" aria-hidden />
                    {t('pro3.doc.patients.recentMedicines')}
                  </span>
                  {p.meds.length === 0 ? (
                    <span className="mt-2 block text-base text-sw-muted">—</span>
                  ) : (
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      {p.meds.map((m) => (
                        <Sticker key={m} tone="sage">{m}</Sticker>
                      ))}
                      {p.meds.length === 6 && (
                        <Sticker tone="sage">{t('pro3.doc.patients.moreMeds')}</Sticker>
                      )}
                    </span>
                  )}
                </span>

                {p.consent && (
                  <span className="mt-4 block rounded-[20px] bg-sw-sage px-4 py-3 text-base text-sw-muted">
                    {t('pro3.doc.patients.scope')}{' '}
                    <span className="font-semibold text-sw-forest">
                      {t(`consent.scope.${p.consent.scope}`)}
                    </span>
                    {p.consent.expiresAt && (
                      <span>
                        {' '}• {t('pro3.doc.patients.expires', {
                          date: new Date(p.consent.expiresAt).toLocaleDateString(),
                        })}
                      </span>
                    )}
                  </span>
                )}

                <span className="mt-4 flex items-center justify-between gap-2 border-t border-sw-hairline pt-4 text-base text-sw-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="size-5 text-sw-olive" aria-hidden />
                    {t('pro3.doc.patients.lastRx')}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    {new Date(p.lastRxAt).toLocaleDateString()}
                    <span
                      aria-hidden
                      className="flex size-10 items-center justify-center rounded-full bg-sw-sage text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out group-hover:bg-sw-lime"
                    >
                      <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                    </span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto rounded-[22px] border-sw-hairline bg-sw-card pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-2xl">
          <DialogHeader>
            <Eyebrow className="text-[13px] font-extrabold">{t('pro3.doc.patients.eyebrow')}</Eyebrow>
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
              {selected.prescriptions.map((p) => {
                const itemsCount = (p.items || []).length
                const firstMed = (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly')
                return (
                  <article
                    key={p.id}
                    className="space-y-3 rounded-[20px] border border-sw-hairline p-4 sm:p-5"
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
                              ? new Date(p.issuedAt).toLocaleDateString()
                              : new Date(p.createdAt).toLocaleDateString(),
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
                      <p className="rounded-[20px] bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-ink">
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
