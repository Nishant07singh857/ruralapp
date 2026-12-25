'use client'

// Screen 3 Parivaar card · Screen 4 Maa card · Screen 5 Bachcha card.
// Teeno ek hi household detail se bante hain (member + visits wahi se).

import * as React from 'react'
import { ArrowLeft, Baby, Check, ChevronRight, Clock, HeartPulse, Phone, TriangleAlert, Users } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { cn } from '@/lib/utils'
import { fetchHousehold, fetchHouseholds, stashMemberContext } from './asha-api'
import { ageInDays, hbncSchedule } from './logic'
import { memberKind, type AshaHouseholdDetail, type AshaMember, type AshaVisitRecord } from './types'
import { kindLabelKey } from './home'
import {
  EmptyBlock, ErrorBlock, LangPill, PrimaryButton, ResultPill, ScreenHead,
  SecondaryButton, ShowMore, SkeletonList, SyncBanner, asArray, formatDate, tOr, useLoad, useVisibleCount,
} from './ui'

function BackToVillage() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  return (
    <SecondaryButton onClick={() => setView('asha-village')}>
      <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
      {t('asha.village.title')}
    </SecondaryButton>
  )
}

function VisitHistory({ visits: rawVisits }: { visits: AshaVisitRecord[] }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const visits = asArray(rawVisits)
  const visible = useVisibleCount(10, visits.length)
  if (visits.length === 0) {
    return <p className="text-lg text-sw-muted">{t('asha.household.noVisits')}</p>
  }
  const sorted = [...visits].sort((a, b) =>
    String(b.recordedAt ?? b.createdAt ?? '').localeCompare(String(a.recordedAt ?? a.createdAt ?? '')),
  )
  return (
    <ul className="space-y-2">
      {sorted.slice(0, visible.count).map((visit) => (
        <li
          key={visit.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-sw-hairline bg-sw-card px-4 py-3"
        >
          <span className="text-lg font-bold text-sw-ink">
            {formatDate(visit.recordedAt ?? visit.createdAt, lang)}
          </span>
          {visit.visitType || visit.type ? (
            <span className="text-base font-semibold text-sw-muted">
              {(visit.visitType ?? visit.type) === 'ANC' ? t('asha.kind.mother')
                : (visit.visitType ?? visit.type) === 'HBNC' ? t('asha.kind.child')
                : t('asha.kind.other')}
            </span>
          ) : null}
          {Array.isArray(visit.reasons) && visit.reasons.length > 0 ? (
            <span className="w-full text-base leading-snug text-destructive">{visit.reasons.join(' · ')}</span>
          ) : null}
          {visit.systolic != null && visit.diastolic != null ? (
            <span className="text-base font-semibold text-sw-ink">
              {t('asha.visit.bpShort')} {visit.systolic}/{visit.diastolic}
            </span>
          ) : null}
          {visit.weightKg != null ? (
            <span className="text-base font-semibold text-sw-ink">
              {t('asha.visit.weightShort')} {visit.weightKg} kg
            </span>
          ) : null}
          {visit.tempC != null ? (
            <span className="text-base font-semibold text-sw-ink">{visit.tempC}°C</span>
          ) : null}
          <span className="ms-auto"><ResultPill result={visit.result} /></span>
        </li>
      ))}
      <li>
        <ShowMore shown={Math.min(visible.count, sorted.length)} total={sorted.length}
          onMore={visible.showMore} label={tOr(t, 'asha.common.showMore', 'Show more')}
          countLabel={tOr(t, 'asha.common.showing', `Showing ${Math.min(visible.count, sorted.length)} of ${sorted.length}`, { shown: Math.min(visible.count, sorted.length), total: sorted.length })} />
      </li>
    </ul>
  )
}

function MemberActions({
  household, member,
}: {
  household: AshaHouseholdDetail
  member: AshaMember
}) {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const go = (view: 'asha-visit' | 'asha-danger') => {
    stashMemberContext({
      memberId: member.id, name: member.name, kind: member.kind,
      householdId: household.id, householdHead: household.headName,
      highRisk: !!member.highRisk,
    })
    setView(view, { memberId: member.id, kind: member.kind })
  }
  return (
    <div className="flex flex-wrap gap-2">
      <PrimaryButton onClick={() => go('asha-visit')} className="flex-1 sm:flex-none">
        {t('asha.home.startVisit')}
      </PrimaryButton>
      <SecondaryButton onClick={() => go('asha-danger')} className="min-h-14 flex-1 text-xl sm:flex-none">
        <TriangleAlert className="h-6 w-6 text-destructive" aria-hidden />
        {t('asha.danger.title')}
      </SecondaryButton>
    </div>
  )
}

// --- Screen 3: Parivaar card ----------------------------------------------

export function AshaHousehold() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const householdId = useAppStore((s) => s.viewParams.id)
  const { data, error, loading, reload } = useLoad(
    () => fetchHousehold(householdId ?? ''),
    [householdId],
  )

  if (!householdId) {
    return (
      <div className="space-y-5 pb-4">
        <BackToVillage />
        <EmptyBlock title={t('asha.village.empty')} body={t('asha.village.emptyBody')} />
      </div>
    )
  }

  return (
    <div className="space-y-5 pb-4">
      <BackToVillage />
      <SyncBanner />
      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && !loading ? (
        <>
          <ScreenHead
            eyebrow={t('asha.household.title')}
            title={data.headName}
            sub={[data.landmark, data.village].filter(Boolean).join(' · ') || undefined}
          />
          {data.demo ? (
            <span className="inline-block rounded-full bg-sw-sage px-3 py-1 text-sm font-bold uppercase tracking-wide text-sw-forest dark:bg-sw-mint">
              {t('asha.village.demo')}
            </span>
          ) : null}
          {data.phone ? (
            <a
              href={`tel:${data.phone}`}
              className="sw-press inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 text-lg font-bold text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              <Phone className="h-5 w-5" aria-hidden />
              {data.phone}
            </a>
          ) : null}

          <section aria-label={t('asha.household.members')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">
              {t('asha.household.members')} ({asArray(data.members).length})
            </h2>
            {asArray(data.members).map((member) => {
              const kind = memberKind(member.kind)
              const open = () => {
                stashMemberContext({
                  memberId: member.id, name: member.name, kind: member.kind,
                  householdId: data.id, householdHead: data.headName,
                  highRisk: !!member.highRisk,
                })
                if (kind === 'MOTHER') setView('asha-mother', { id: member.id, householdId: data.id })
                else if (kind === 'CHILD') setView('asha-child', { id: member.id, householdId: data.id })
                else setView('asha-visit', { memberId: member.id, kind: member.kind })
              }
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={open}
                  className="sw-press flex min-h-20 w-full items-center gap-3 rounded-card border border-sw-hairline bg-sw-card p-4 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 hover:bg-sw-sage"
                >
                  <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                    {kind === 'MOTHER'
                      ? <HeartPulse className="h-6 w-6" />
                      : kind === 'CHILD'
                        ? <Baby className="h-6 w-6" />
                        : <Users className="h-6 w-6" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-xl font-bold leading-tight text-sw-ink">{member.name}</span>
                      <ResultPill result={member.lastResult} />
                    </span>
                    <span className="mt-0.5 block text-base leading-snug text-sw-muted">
                      {t(kindLabelKey(member.kind))}
                      {Number.isFinite(member.pregnancyWeek) ? ` · ${t('asha.mother.week', { week: member.pregnancyWeek as number })}` : ''}
                      {member.highRisk ? ` · ${t('asha.mother.highRisk')}` : ''}
                    </span>
                  </span>
                  <ChevronRight className="h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
                </button>
              )
            })}
          </section>

          <section aria-label={t('asha.household.visits')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">{t('asha.household.visits')}</h2>
            <VisitHistory visits={data.visits} />
          </section>
        </>
      ) : null}
    </div>
  )
}

// --- Screen 4/5 ka saajha dhancha ------------------------------------------

function useMemberDetail() {
  const memberId = useAppStore((s) => s.viewParams.id)
  const householdId = useAppStore((s) => s.viewParams.householdId)
  const load = useLoad(
    async () => {
      if (householdId) return fetchHousehold(householdId)
      // Seedha link/refresh: member id se household khojo (error nahi).
      const households = await fetchHouseholds('')
      const found = asArray(households).find((h) => asArray(h.members).some((m) => m.id === memberId))
      if (!found) throw new Error('member not found')
      return fetchHousehold(found.id)
    },
    [householdId, memberId],
  )
  const member = asArray(load.data?.members).find((m) => m.id === memberId) ?? null
  // Sirf isi member ki visit — bina memberId wali har card me nahi ghusegi.
  const visits = asArray(load.data?.visits).filter((v) => v.memberId === memberId)
  return { ...load, memberId, householdId: householdId ?? load.data?.id, member, visits }
}

function DetailShell({
  title, children,
}: {
  title: string
  children: React.ReactNode
}) {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const householdId = useAppStore((s) => s.viewParams.householdId)
  return (
    <div className="space-y-5 pb-4">
      <SecondaryButton
        onClick={() => (householdId
          ? setView('asha-household', { id: householdId })
          : setView('asha-village'))}
      >
        <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
        {t('asha.household.title')}
      </SecondaryButton>
      <SyncBanner />
      <ScreenHead eyebrow={t('asha.title')} title={title} />
      <LangPill />
      {children}
    </div>
  )
}

function FactTile({ label, value, alert }: { label: string; value: string; alert?: boolean }) {
  return (
    <div
      className={cn(
        'min-h-24 rounded-card border p-4',
        alert ? 'border-amber-400/60 bg-amber-400/15' : 'border-sw-hairline bg-sw-card',
      )}
    >
      <span className="block text-base font-semibold leading-snug text-sw-muted">{label}</span>
      <span className="mt-1 block break-words text-2xl font-bold leading-tight text-sw-ink">{value}</span>
    </div>
  )
}

// --- Screen 4: Maa card -----------------------------------------------------

export function AshaMother() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const { data, error, loading, reload, member, visits } = useMemberDetail()
  const lastBp = [...visits]
    .sort((a, b) => String(b.recordedAt ?? b.createdAt ?? '').localeCompare(String(a.recordedAt ?? a.createdAt ?? '')))
    .find((v) => v.systolic != null && v.diastolic != null)

  return (
    <DetailShell title={member?.name ?? t('asha.mother.title')}>
      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && member && !loading ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <FactTile
              label={t('asha.mother.weekLabel')}
              value={Number.isFinite(member.pregnancyWeek) ? t('asha.mother.week', { week: member.pregnancyWeek as number }) : '—'}
            />
            <FactTile label={t('asha.mother.edd')} value={formatDate(member.edd, lang)} />
            <FactTile
              label={t('asha.mother.lastBp')}
              value={lastBp ? `${lastBp.systolic}/${lastBp.diastolic}` : t('asha.mother.noRecord')}
              alert={!!lastBp && ((lastBp.systolic ?? 0) >= 140 || (lastBp.diastolic ?? 0) >= 90)}
            />
            <FactTile
              label={t('asha.mother.highRiskLabel')}
              value={member.highRisk ? t('common.yes') : t('common.no')}
              alert={!!member.highRisk}
            />
          </div>
          {member.highRisk ? (
            <p className="flex items-start gap-2 rounded-card border border-amber-400/60 bg-amber-400/15 px-4 py-3 text-lg font-semibold leading-snug text-sw-ink">
              <TriangleAlert className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
              {t('asha.mother.highRiskNote')}
            </p>
          ) : null}
          <MemberActions household={data} member={member} />
          <section aria-label={t('asha.mother.ancRecord')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">{t('asha.mother.ancRecord')}</h2>
            <VisitHistory visits={visits} />
          </section>
        </>
      ) : null}
      {data && !member && !loading ? (
        <EmptyBlock title={t('asha.village.empty')} body={t('asha.village.emptyBody')} />
      ) : null}
    </DetailShell>
  )
}

// --- Screen 5: Bachcha card -------------------------------------------------

export function AshaChild() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const { data, error, loading, reload, member, visits } = useMemberDetail()
  const age = ageInDays(member?.dob)
  const schedule = hbncSchedule(
    member?.dob,
    visits.map((v) => v.recordedAt ?? v.createdAt),
  )
  const lastWeight = [...visits]
    .sort((a, b) => String(b.recordedAt ?? b.createdAt ?? '').localeCompare(String(a.recordedAt ?? a.createdAt ?? '')))
    .find((v) => v.weightKg != null)

  return (
    <DetailShell title={member?.name ?? t('asha.child.title')}>
      {loading ? <SkeletonList rows={3} /> : null}
      {error && !loading ? <ErrorBlock onRetry={() => void reload()} /> : null}
      {data && member && !loading ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <FactTile label={t('asha.child.dob')} value={formatDate(member.dob, lang)} />
            <FactTile
              label={t('asha.child.ageLabel')}
              value={age != null ? t.plural('asha.child.ageDays', age, { days: age }) : '—'}
            />
            <FactTile
              label={t('asha.child.birthWeight')}
              value={Number.isFinite(member.birthWeightKg) ? `${member.birthWeightKg} kg` : '—'}
              alert={Number.isFinite(member.birthWeightKg) && (member.birthWeightKg as number) < 1.8}
            />
            <FactTile
              label={t('asha.child.lastWeight')}
              value={lastWeight ? `${lastWeight.weightKg} kg` : t('asha.mother.noRecord')}
              alert={!!lastWeight && (lastWeight.weightKg ?? 99) < 1.8}
            />
          </div>

          <section aria-label={t('asha.child.hbncTitle')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">{t('asha.child.hbncTitle')}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {schedule.map((slot) => (
                <div
                  key={slot.day}
                  className={cn(
                    'flex min-h-24 flex-col justify-between rounded-card border p-4',
                    slot.state === 'done' && 'border-transparent bg-sw-mint text-sw-ink',
                    slot.state === 'due' && 'border-destructive/40 bg-destructive/10 text-sw-ink',
                    slot.state === 'upcoming' && 'border-sw-hairline bg-sw-card text-sw-ink',
                  )}
                >
                  <span className="flex items-center gap-2 text-xl font-bold">
                    {slot.state === 'done'
                      ? <Check className="h-6 w-6 text-sw-forest" aria-hidden />
                      : <Clock className="h-6 w-6 text-sw-muted" aria-hidden />}
                    {t('asha.child.day', { day: slot.day })}
                  </span>
                  <span className="mt-1 text-base font-semibold leading-snug text-sw-muted">
                    {t(`asha.child.${slot.state}`)}
                    {slot.dueDate ? ` · ${formatDate(slot.dueDate, lang)}` : ` · ${t('asha.child.dob')}: —`}
                    {slot.state === 'due' && slot.dueDate
                      ? ` · ${Math.max(0, Math.floor((Date.now() - new Date(slot.dueDate).getTime()) / 86_400_000))}d`
                      : ''}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <MemberActions household={data} member={member} />
          <section aria-label={t('asha.household.visits')} className="space-y-3">
            <h2 className="text-xl font-semibold text-sw-ink">{t('asha.household.visits')}</h2>
            <VisitHistory visits={visits} />
          </section>
        </>
      ) : null}
      {data && !member && !loading ? (
        <EmptyBlock title={t('asha.village.empty')} body={t('asha.village.emptyBody')} />
      ) : null}
    </DetailShell>
  )
}
