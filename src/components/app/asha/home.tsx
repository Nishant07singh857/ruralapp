'use client'

// Screen 1 Aaj ka din · Screen 2 Mera gaon · Screen 10 Follow-up yaad.

import * as React from 'react'
import {
  Baby, CalendarClock, ChevronRight, HeartPulse, Home, Plus, Search, Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'
import {
  createHousehold, fetchAshaMe, fetchHouseholds, stashMemberContext,
} from './asha-api'
import { memberKind, sortByResult, type AshaHousehold, type AshaTodayItem } from './types'
import { isValidIndianMobile } from '@/components/app/common/validate'
import {
  EmptyBlock, ErrorBlock, LangPill, PrimaryButton, ResultPill, ScreenHead,
  SecondaryButton, ShowMore, SkeletonList, SyncBanner, TextField, asArray, formatDate, tOr, useLoad, useInFlightGuard, useVisibleCount } from './ui'

function KindIcon({ kind }: { kind: string }) {
  const k = memberKind(kind)
  if (k === 'MOTHER') return <HeartPulse className="h-6 w-6" aria-hidden />
  if (k === 'CHILD') return <Baby className="h-6 w-6" aria-hidden />
  return <Users className="h-6 w-6" aria-hidden />
}

export function kindLabelKey(kind: string): string {
  const k = memberKind(kind)
  return k === 'MOTHER' ? 'asha.kind.mother' : k === 'CHILD' ? 'asha.kind.child' : 'asha.kind.other'
}

function TodayRow({ item, focal }: { item: AshaTodayItem; focal?: boolean }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setView = useAppStore((s) => s.setView)
  const start = () => {
    stashMemberContext({
      memberId: item.memberId, name: item.name, kind: item.kind,
      householdId: item.householdId ?? undefined,
      householdHead: item.householdHead ?? undefined,
      highRisk: Array.isArray(item.highRisk) ? item.highRisk.length > 0 : !!item.highRisk,
    })
    setView('asha-visit', { memberId: item.memberId, kind: item.kind })
  }
  return (
    <div
      className={cn(
        'rounded-sheet border p-4 sm:p-5',
        focal
          ? 'border-transparent bg-[linear-gradient(155deg,var(--sw-forest)_0%,var(--sw-forest-deep)_85%)] text-sw-cream shadow-lift'
          : 'border-sw-hairline bg-sw-card text-sw-ink',
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden
          className={cn(
            'flex size-12 shrink-0 items-center justify-center rounded-full',
            focal ? 'bg-sw-lime text-sw-forest' : 'bg-sw-mint text-sw-forest',
          )}
        >
          <KindIcon kind={item.kind} />
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn('break-words font-bold leading-tight', focal ? 'text-2xl' : 'text-xl')}>
            {item.name}
          </p>
          <p className={cn('mt-0.5 text-base leading-snug', focal ? 'text-sw-cream/85' : 'text-sw-muted')}>
            {t(kindLabelKey(item.kind))}
            {item.householdHead ? ` · ${item.householdHead}` : ''}
            {item.edd ? ` · ${t('asha.mother.edd')}: ${formatDate(item.edd, lang)}` : ''}
            {item.dob ? ` · ${t('asha.child.dob')}: ${formatDate(item.dob, lang)}` : ''}
          </p>
        </div>
        <ResultPill result={item.lastResult} />
      </div>
      {focal ? (
        <button
          type="button"
          onClick={start}
          className="sw-press mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-sw-lime px-6 text-xl font-bold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-white/70"
        >
          {t('asha.home.startVisit')}
          <ChevronRight className="h-6 w-6 rtl:-scale-x-100" aria-hidden />
        </button>
      ) : (
        <button
          type="button"
          onClick={start}
          className="sw-press mt-3 inline-flex min-h-12 items-center gap-1 rounded-full bg-sw-sage px-4 text-lg font-bold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 dark:bg-sw-mint"
        >
          {t('asha.home.startVisit')}
          <ChevronRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
        </button>
      )}
    </div>
  )
}

// --- Screen 1: Aaj ka din -------------------------------------------------

export function AshaHome() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const { data, error, loading, reload } = useLoad(fetchAshaMe)

  // No worker-record language force (re-audit 2B): English default
  // always (owner rule); LangPill explicit choice persists, and the
  // account preferredLanguage already applied at login/restore.

  const today = data ? sortByResult(asArray(data.today)) : []
  const visible = useVisibleCount(10)
  const counts = data?.counts
  const countTiles = counts
    ? [
        { key: 'households', value: Number.isFinite(counts.households) ? counts.households : 0, view: 'asha-village' as const },
        { key: 'mothers', value: Number.isFinite(counts.mothers) ? counts.mothers : 0, view: 'asha-village' as const, kind: 'MOTHER' },
        { key: 'children', value: Number.isFinite(counts.children) ? counts.children : 0, view: 'asha-village' as const, kind: 'CHILD' },
        { key: 'redOpen', value: Number.isFinite(counts.redOpen) ? counts.redOpen : 0, view: 'asha-referrals' as const },
        { key: 'pendingReferrals', value: Number.isFinite(counts.pendingReferrals) ? counts.pendingReferrals : 0, view: 'asha-referrals' as const },
      ]
    : []

  return (
    <div className="space-y-5 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHead
          eyebrow={t('asha.title')}
          title={t('asha.home.title')}
          sub={data?.worker?.village
            ? t('asha.home.subtitle', { village: data.worker.village })
            : undefined}
        />
        <LangPill />
      </div>
      <SyncBanner />

      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}

      {data && !loading ? (
        <>
          {today.length > 0 ? (
            <section aria-label={t('asha.home.todayVisits')} className="space-y-3">
              <h2 className="text-xl font-semibold text-sw-ink">
                {t('asha.home.todayVisits', { count: today.length })}
              </h2>
              <TodayRow item={today[0]} focal />
              {today.slice(1, visible.count).map((item) => (
                <TodayRow key={`${item.memberId}-${item.lastResult ?? ''}`} item={item} />
              ))}
            </section>
          ) : (
            <EmptyBlock title={t('asha.home.noVisits')} body={t('asha.home.noVisitsBody')} />
          )}

          <section aria-label={t('asha.home.countsTitle')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">{t('asha.home.countsTitle')}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {countTiles.map((tile) => (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => setView(tile.view, 'kind' in tile && tile.kind ? { kind: tile.kind } : undefined)}
                  className={cn(
                    'sw-press min-h-24 rounded-card border p-4 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
                    tile.key === 'redOpen' && tile.value > 0
                      ? 'border-destructive/40 bg-destructive/10 text-sw-ink'
                      : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage',
                  )}
                >
                  <span className="block text-3xl font-bold leading-none">{tile.value}</span>
                  <span className="mt-1.5 block text-base font-semibold leading-snug text-sw-muted">
                    {t(`asha.home.counts.${tile.key}`)}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <ShowMore shown={Math.min(visible.count, today.length)} total={today.length}
            onMore={visible.showMore} label={tOr(t, 'asha.common.showMore', 'Show more')}
            countLabel={tOr(t, 'asha.common.showing', `Showing ${Math.min(visible.count, today.length)} of ${today.length}`, { shown: Math.min(visible.count, today.length), total: today.length })} />
          {asArray(data.followups).length > 0 ? (
            <SecondaryButton onClick={() => setView('asha-followup')} className="w-full sm:w-auto">
              <CalendarClock className="h-5 w-5" aria-hidden />
              {t.plural('asha.home.followupsDue', asArray(data.followups).length)}
            </SecondaryButton>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

// --- Screen 2: Mera gaon --------------------------------------------------

interface DraftMember { name: string; kind: string; date: string }

function AddHouseholdForm({ onSaved, onCancel, existing }: { onSaved: () => void; onCancel: () => void; existing: AshaHousehold[] }) {
  const t = useT()
  const guard = useInFlightGuard()
  const draft = React.useMemo(() => {
    try {
      const raw = sessionStorage.getItem('swasth-asha-household-draft')
      const parsed = raw ? JSON.parse(raw) : null
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch { return null }
  }, [])
  const [headName, setHeadName] = React.useState(draft?.headName || '')
  const [landmark, setLandmark] = React.useState(draft?.landmark || '')
  const [phone, setPhone] = React.useState(draft?.phone || '')
  const [consent, setConsent] = React.useState(false)
  const [members, setMembers] = React.useState<DraftMember[]>(
    Array.isArray(draft?.members) && draft.members.length > 0
      ? draft.members.filter((m: any) => m && typeof m === 'object').map((m: any) => ({
          name: m.name || '', kind: m.kind || 'OTHER', date: m.date || '',
        }))
      : [{ name: '', kind: 'MOTHER', date: '' }],
  )
  React.useEffect(() => {
    try {
      sessionStorage.setItem('swasth-asha-household-draft', JSON.stringify({ headName, landmark, phone, members }))
    } catch { /* ignore */ }
  }, [headName, landmark, phone, members])
  const [saving, setSaving] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)

  const save = async () => {
    if (!headName.trim()) { setProblem(t('asha.household.requiredHead')); return }
    if (phone.trim() && !isValidIndianMobile(phone)) { setProblem(t('common.error')); return }
    if (existing.some((h) => h.headName.trim().toLowerCase() === headName.trim().toLowerCase() &&
      (h.phone ?? '').replace(/\D/g, '').slice(-10) === phone.replace(/\D/g, '').slice(-10) && phone.trim())) {
      setProblem(t('common.error')); return
    }
    const today = new Date(); today.setHours(0, 0, 0, 0)
    for (const m of members) {
      if ((m.name.trim() && !m.kind) || (m.date && !m.name.trim())) { setProblem(t('common.error')); return }
      if (m.date) {
        const d = new Date(m.date)
        if (!Number.isFinite(d.getTime())) { setProblem(t('common.error')); return }
        if (m.kind === 'MOTHER' && (d < today || d.getTime() > today.getTime() + 300 * 86_400_000)) { setProblem(t('common.error')); return }
        if (m.kind === 'CHILD' && d > today) { setProblem(t('common.error')); return }
      }
    }
    if (!consent) { setProblem(t('asha.household.consentRequired')); return }
    if (!guard.tryStart('setSaving')) return
    setSaving(true)
    setProblem(null)
    try {
      await createHousehold({
        headName: headName.trim(),
        landmark: landmark.trim() || undefined,
        phone: phone.trim() || undefined,
        consentGiven: true,
        members: members
          .filter((m) => m.name.trim())
          .map((m) => ({
            name: m.name.trim(),
            kind: m.kind === 'OTHER' ? 'ADULT' : m.kind,
            edd: m.kind === 'MOTHER' && m.date ? new Date(m.date).toISOString() : undefined,
            dob: m.kind === 'CHILD' && m.date ? new Date(m.date).toISOString() : undefined,
          })),
      })
      toast.success(t('asha.household.saved'))
      try { sessionStorage.removeItem('swasth-asha-household-draft') } catch { /* ignore */ }
      onSaved()
    } catch {
      setProblem(t('common.error'))
    } finally {
      guard.end('setSaving'); setSaving(false)
    }
  }

  return (
    <section aria-label={t('asha.household.addTitle')} className="space-y-4 rounded-sheet border border-sw-hairline bg-sw-card p-4 sm:p-5">
      <h2 className="text-2xl font-semibold text-sw-ink">{t('asha.household.addTitle')}</h2>
      <TextField label={t('asha.household.headName')} value={headName} onChange={setHeadName} autoComplete="name" />
      <TextField label={t('asha.household.landmarkLabel')} value={landmark} onChange={setLandmark} />
      <TextField label={t('asha.household.phoneLabel')} value={phone} onChange={setPhone} type="tel" autoComplete="tel" />

      <div className="space-y-3">
        <h3 className="text-lg font-bold text-sw-ink">{t('asha.household.members')}</h3>
        {members.map((member, i) => (
          <div key={i} className="space-y-2 rounded-card border border-sw-hairline p-3">
            <TextField
              label={t('asha.household.memberName')}
              value={member.name}
              onChange={(v) => setMembers(members.map((m, j) => (j === i ? { ...m, name: v } : m)))}
            />
            <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('asha.household.memberKind')}>
              {(['MOTHER', 'CHILD', 'OTHER'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={member.kind === kind}
                  onClick={() => setMembers(members.map((m, j) => (j === i ? { ...m, kind } : m)))}
                  className={cn(
                    'sw-press min-h-12 rounded-full px-2 text-base font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
                    member.kind === kind ? 'bg-sw-lime text-sw-forest' : 'border border-sw-hairline text-sw-muted',
                  )}
                >
                  {t(kindLabelKey(kind))}
                </button>
              ))}
            </div>
            {members.length > 1 ? (
              <SecondaryButton onClick={() => setMembers(members.filter((_, j) => j !== i))}>
                {t('common.discard')}
              </SecondaryButton>
            ) : null}
            {member.kind !== 'OTHER' ? (
              <TextField
                label={member.kind === 'MOTHER' ? t('asha.mother.edd') : t('asha.child.dob')}
                value={member.date}
                type="date"
                onChange={(v) => setMembers(members.map((m, j) => (j === i ? { ...m, date: v } : m)))}
              />
            ) : null}
          </div>
        ))}
        <SecondaryButton onClick={() => setMembers([...members, { name: '', kind: 'OTHER', date: '' }])}>
          <Plus className="h-5 w-5" aria-hidden />
          {t('asha.household.addMember')}
        </SecondaryButton>
      </div>

      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-card bg-sw-sage px-4 py-3 dark:bg-sw-mint">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="size-6 shrink-0 accent-sw-forest"
        />
        <span className="text-lg font-semibold leading-snug text-sw-ink">{t('asha.household.consentLabel')}</span>
      </label>

      {problem ? <p role="alert" className="text-lg font-semibold text-destructive">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton onClick={() => void save()} disabled={saving} loading={saving}>
          {saving ? t('common.loading') : t('asha.household.save')}
        </PrimaryButton>
        <SecondaryButton onClick={onCancel} className="min-h-14 text-xl">{t('common.cancel')}</SecondaryButton>
      </div>
    </section>
  )
}

function HouseholdRow({ household }: { household: AshaHousehold }) {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const members = asArray(household.members)
  const mothers = members.filter((m) => memberKind(m.kind) === 'MOTHER').length
  const children = members.filter((m) => memberKind(m.kind) === 'CHILD').length
  const highRisk = members.some((m) => m.highRisk)
  const worst = members
    .map((m) => m.lastResult)
    .find((r) => (r ?? '').toUpperCase().includes('RED'))
    ?? members.map((m) => m.lastResult).find(Boolean)
  return (
    <button
      type="button"
      onClick={() => setView('asha-household', { id: household.id })}
      className="sw-press flex min-h-20 w-full items-center gap-3 rounded-card border border-sw-hairline bg-sw-card p-4 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 hover:bg-sw-sage"
    >
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
        <Home className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="break-words text-xl font-bold leading-tight text-sw-ink">{household.headName}</span>
          {household.demo ? (
            <span className="rounded-full bg-sw-sage px-2.5 py-0.5 text-sm font-bold uppercase tracking-wide text-sw-forest dark:bg-sw-mint">
              {t('asha.village.demo')}
            </span>
          ) : null}
          <ResultPill result={worst} />
        </span>
        <span className="mt-0.5 block text-base leading-snug text-sw-muted">
          {[household.landmark, household.village].filter(Boolean).join(' · ')}
          {household.landmark || household.village ? ' · ' : ''}
          {t.plural('asha.village.members', members.length)}
          {mothers > 0 ? ` · ${t('asha.kind.mother')} ${mothers}` : ''}
          {children > 0 ? ` · ${t('asha.kind.child')} ${children}` : ''}
          {highRisk ? ` · ${t('asha.village.highRisk')}` : ''}
        </span>
      </span>
      <ChevronRight className="h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
    </button>
  )
}

export function AshaVillage() {
  const t = useT()
  const kindFilter = useAppStore((s) => s.viewParams.kind)
  const [query, setQuery] = React.useState('')
  const [debounced, setDebounced] = React.useState('')
  const [adding, setAdding] = React.useState(false)

  React.useEffect(() => {
    const id = setTimeout(() => setDebounced(query), 350)
    return () => clearTimeout(id)
  }, [query])

  const { data, error, loading, reload } = useLoad(
    () => fetchHouseholds(debounced),
    [debounced],
  )
  const visible = useVisibleCount(15, `${debounced}|${kindFilter || ''}`)
  const households = asArray(data)
  const filteredHouseholds = households.filter(
    (h) => !kindFilter || asArray(h.members).some((m) => memberKind(m.kind) === kindFilter),
  )

  // pb-20: aakhri save/send keyboard + bottom nav/FAB ke peeche na chhupe
  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHead eyebrow={t('asha.title')} title={t('asha.village.title')} />
        <LangPill />
      </div>
      <SyncBanner />

      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{t('asha.village.searchPlaceholder')}</span>
          <Search className="pointer-events-none absolute start-4 top-1/2 h-6 w-6 -translate-y-1/2 text-sw-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('asha.village.searchPlaceholder')}
            className="min-h-14 w-full rounded-2xl border border-input bg-sw-card ps-12 pe-4 text-xl text-sw-ink outline-none placeholder:text-sw-muted focus:border-sw-olive focus:ring-[3px] focus:ring-sw-olive/40"
          />
        </label>
      </div>

      {adding ? (
        <AddHouseholdForm existing={data ?? []} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); void reload() }} />
      ) : (
        <PrimaryButton onClick={() => setAdding(true)}>
          <Plus className="h-6 w-6" aria-hidden />
          {t('asha.village.addHousehold')}
        </PrimaryButton>
      )}

      {loading ? <SkeletonList rows={4} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && !loading ? (
        filteredHouseholds.length > 0 ? (
          <div className="space-y-3">
            {filteredHouseholds.slice(0, visible.count).map((household) => (
              <HouseholdRow key={household.id} household={household} />
            ))}
            <ShowMore shown={Math.min(visible.count, filteredHouseholds.length)} total={filteredHouseholds.length}
              onMore={visible.showMore} label={tOr(t, 'asha.common.showMore', 'Show more')}
              countLabel={tOr(t, 'asha.common.showing', `Showing ${Math.min(visible.count, filteredHouseholds.length)} of ${filteredHouseholds.length}`, { shown: Math.min(visible.count, filteredHouseholds.length), total: filteredHouseholds.length })} />
          </div>
        ) : households.length > 0 || debounced ? (
          <EmptyBlock title={tOr(t, 'asha.common.noMatches', 'No matches found')} />
        ) : (
          <EmptyBlock title={t('asha.village.empty')} body={t('asha.village.emptyBody')} />
        )
      ) : null}
    </div>
  )
}

// --- Screen 10: Follow-up yaad --------------------------------------------

export function AshaFollowup() {
  const t = useT()
  const { data, error, loading, reload } = useLoad(fetchAshaMe)
  const visible = useVisibleCount(12)
  const followups = data
    ? sortByResult([...new Map(asArray(data.followups).map((f) => [f.memberId, f])).values()])
    : []
  return (
    <div className="space-y-5 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ScreenHead eyebrow={t('asha.title')} title={t('asha.followup.title')} sub={t('asha.followup.subtitle')} />
        <LangPill />
      </div>
      <SyncBanner />
      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && !loading ? (
        followups.length > 0 ? (
          <div className="space-y-3">
            {followups.slice(0, visible.count).map((item) => (
              <TodayRow key={item.memberId} item={item} />
            ))}
            <ShowMore shown={Math.min(visible.count, followups.length)} total={followups.length}
              onMore={visible.showMore} label={tOr(t, 'asha.common.showMore', 'Show more')}
              countLabel={tOr(t, 'asha.common.showing', `Showing ${Math.min(visible.count, followups.length)} of ${followups.length}`, { shown: Math.min(visible.count, followups.length), total: followups.length })} />
          </div>
        ) : (
          <EmptyBlock title={t('asha.followup.empty')} body={t('asha.followup.emptyBody')} />
        )
      ) : null}
    </div>
  )
}
