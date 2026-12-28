'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  Stethoscope, CalendarClock, Users, FileText, Wallet, ChevronRight,
  ShieldCheck, Star, ClipboardList, Clock, Pill, Heart,
  AlertCircle, Languages, RefreshCw,
} from 'lucide-react'
import { Currency, Freshness } from '@/components/app/common/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import { DoctorAshaReferrals } from './asha-referrals'
import {
  cardClass, dateLocale, fmtDateTime, fmtTime, initials, last7Days, pillButtonClass, relTimeLabel, riseClass, riseStyle, safeNum, SectionHead, StatusPill, useInFlightGuard,
} from './shared'
import { StatHero } from '@/components/design/stat-hero'
import { RichRow } from '@/components/design/rich-row'
import { Timeline } from '@/components/design/timeline'
import { ActivityFeed } from '@/components/design/activity-feed'
import { EmptyArt } from '@/components/design/empty-art'
import { SectionCard } from '@/components/design/section-card'
import { friendlyError } from '@/lib/friendly-error'

interface DoctorProfile {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  verificationStatus: string // PENDING | APPROVED | REJECTED
  rating: number
}

interface UserProfile {
  id: string
  name: string
  email: string
  role: string
  doctor: DoctorProfile | null
}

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
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
  patient?: { id: string; user?: { name: string } | null } | null
}

interface Appointment {
  id: string
  scheduledAt: string
  status: string
  reason: string | null
  fee: number // paise
  paymentStatus: string
  patient?: { id: string; user?: { name: string } | null } | null
}

const UPCOMING_STATUSES = ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS']

/**
 * Compact in-card empty row. The dashboard has ONE focal EmptyArt (the
 * next-patient slot); secondary sections that are empty use this tight
 * row instead of stacking more full-height art cards, which read as
 * whitespace with no hierarchy on laptop.
 */
function CompactEmpty({
  icon,
  title,
  sub,
  action,
}: {
  icon: React.ReactNode
  title: string
  sub: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-card bg-sw-sage px-4 py-4 sm:px-5">
      <span
        aria-hidden
        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest"
      >
        {icon}
      </span>
      <div className="min-w-[min(100%,220px)] flex-1">
        <p className="text-base font-bold leading-snug text-sw-forest">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-sw-muted">{sub}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}

export function DocDashboard() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)

  const [profile, setProfile] = React.useState<DoctorProfile | null>(null)
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [appointments, setAppointments] = React.useState<Appointment[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadedAt, setLoadedAt] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [partialError, setPartialError] = React.useState<string | null>(null)
  const [ashaRed, setAshaRed] = React.useState(0)
  const [refreshing, setRefreshing] = React.useState(false)
  const guard = useInFlightGuard()

  const load = React.useCallback(async () => {
    if (!guard.acquire('load')) return
    setRefreshing(true)
    setError(null)
    try {
    const [profileRes, rxRes, apptRes] = await Promise.allSettled([
      api.get<{ user: UserProfile }>('/profile'),
      api.get<{ items: Prescription[] }>('/prescriptions'),
      api.get<{ items: Appointment[] }>('/appointments'),
    ])
    const failed = [profileRes, rxRes, apptRes].filter((r) => r.status === 'rejected') as PromiseRejectedResult[]
    if (failed.length === 3) {
      setError(friendlyError(failed[0].reason))
    } else {
      if (profileRes.status === 'fulfilled') setProfile(profileRes.value?.user?.doctor || null)
      if (rxRes.status === 'fulfilled') setPrescriptions((rxRes.value?.items || []).filter(Boolean))
      if (apptRes.status === 'fulfilled') setAppointments((apptRes.value?.items || []).filter(Boolean))
      setPartialError(failed.length ? friendlyError(failed[0].reason) : null)
      setLoadedAt(new Date().toISOString())
    }
    } finally {
      guard.release('load')
      setRefreshing(false)
      setLoading(false)
    }
  }, [guard])

  React.useEffect(() => { load() }, [load])

  if (loading) return <DesignLoadingState label={t('common.loading')} rows={4} />
  if (error) {
    return (
      <DesignErrorState
        title={t('common.error')}
        description={error}
        action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  const doctorName = session?.name || t('pro3.doc.dash.doctorFallback')
  const specialty = profile?.specialty || t('pro3.doc.dash.specialtyFallback')
  const rating = safeNum(profile?.rating)
  const verificationStatus = profile?.verificationStatus || 'PENDING'
  const uniquePatients = new Set([...prescriptions.map((p) => p.patient?.id), ...appointments.map((a) => a.patient?.id)].filter(Boolean)).size
  const today = new Date(); today.setHours(0, 0, 0, 0)

  const now = new Date()
  const isToday = (d: Date) => d.toDateString() === now.toDateString()
  const todaysAppointments = appointments
    .filter((a) => UPCOMING_STATUSES.includes(a.status) && isToday(new Date(a.scheduledAt)))
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))
  const upcomingAppointments = appointments
    .filter((a) => UPCOMING_STATUSES.includes(a.status) && +new Date(a.scheduledAt) >= +today)
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))
  // Real earnings: paid, completed consultations this month (fee = paise).
  const earningsThisMonthPaise = appointments
    .filter((a) => a.status === 'COMPLETED' && a.paymentStatus === 'PAID')
    .filter((a) => {
      const d = new Date(a.scheduledAt)
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    })
    .reduce((sum, a) => sum + (Number(a.fee) || 0), 0)
  const completedThisMonth = appointments.filter((a) => {
    const d = new Date(a.scheduledAt)
    return a.status === 'COMPLETED' && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
  }).length

  const queue = todaysAppointments.length > 0 ? todaysAppointments : upcomingAppointments.slice(0, 3)
  const queueCaption =
    todaysAppointments.length > 0
      ? t('pro3.doc.dash.queueToday', { count: todaysAppointments.length })
      : upcomingAppointments.length > 0
        ? t('pro3.doc.dash.queueNext', {
            when: fmtDateTime(upcomingAppointments[0].scheduledAt),
          })
        : t('pro3.doc.dash.queueNone')

  const nextPatient = queue[0] || null
  const earningsSpark = last7Days(
    appointments.filter((a) => a.status === 'COMPLETED' && a.paymentStatus === 'PAID'),
    (a) => a.scheduledAt, (a) => Number(a.fee) || 0,
  )
  const consultSpark = last7Days(
    appointments.filter((a) => a.status === 'COMPLETED'), (a) => a.scheduledAt, () => 1,
  )
  const rxSpark = last7Days(prescriptions, (p) => p.issuedAt || p.createdAt, () => 1)
  const dayDone = appointments.filter((a) => a.status === 'COMPLETED' && isToday(new Date(a.scheduledAt))).length
  const dayTotal = dayDone + todaysAppointments.length
  const activity = [
    ...[...prescriptions].sort((a, b) => +new Date(b.issuedAt || b.createdAt) - +new Date(a.issuedAt || a.createdAt)).slice(0, 4).map((p) => ({
      icon: <Pill className="size-5" aria-hidden />,
      title: (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly'),
      sub: p.patient?.user?.name || t('pro3.doc.common.patientFallback'),
      time: relTimeLabel(p.issuedAt || p.createdAt, t),
      tone: 'muted' as const,
      at: +(new Date(p.issuedAt || p.createdAt)),
    })),
    ...appointments.filter((a) => a.status === 'COMPLETED').sort((a, b) => +new Date(b.scheduledAt) - +new Date(a.scheduledAt)).slice(0, 4).map((a) => ({
      icon: <ClipboardList className="size-5" aria-hidden />,
      title: a.patient?.user?.name || t('pro3.doc.common.patientFallback'),
      sub: t('v6.doc.dash.consultDone'),
      time: relTimeLabel(a.scheduledAt, t),
      tone: 'forest' as const,
      at: +(new Date(a.scheduledAt)),
    })),
  ].sort((x, y) => y.at - x.at).slice(0, 5).map(({ at: _at, ...rest }) => rest)

  // Singular/plural: 'v6.doc.dash.rxSubOne' is pending in the i18n files
  // (coordinator-owned); until it lands, translate() returns the key
  // itself and we fall back to the existing plural string.
  const rxSubOne = t('v6.doc.dash.rxSubOne', { n: 1 })
  const rxSub =
    completedThisMonth === 1 && rxSubOne !== 'v6.doc.dash.rxSubOne'
      ? rxSubOne
      : t('v6.doc.dash.rxSub', { n: completedThisMonth })

  // Action counts, not vanity KPIs: every tile opens its working list.
  return (
    <div className="space-y-4 pb-28 text-sw-ink sm:space-y-6 min-[600px]:pb-4">
      {/* Pane head — who you are, one primary action */}
      <section className={riseClass} style={riseStyle(0)}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span
              aria-hidden
              className="flex size-[56px] shrink-0 items-center justify-center rounded-full bg-sw-forest text-lg font-bold text-sw-lime ring-4 ring-sw-mint"
            >
              {initials(doctorName) || 'D'}
            </span>
            <div className="min-w-0">
              <Eyebrow className="text-sm font-bold">{t('pro3.doc.dash.eyebrow')}</Eyebrow>
              <h1 className="mt-2 text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] break-words text-sw-forest sm:text-[2.125rem]">
                {doctorName}{' '}
                <span className="relative inline-block text-sw-olive">
                  {t('pro3.doc.dash.accent')}
                  <span aria-hidden className="absolute inset-x-0 -bottom-1 h-[5px] rounded-full bg-sw-lime" />
                </span>
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-sw-muted">
                <Stethoscope className="size-5 shrink-0 text-sw-forest" aria-hidden />
                {specialty}
                <span aria-hidden>·</span>
                <span className="tabular-nums">{now.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}</span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={load}
              disabled={refreshing}
              aria-busy={refreshing || undefined}
              aria-label={t('common.refresh')}
              className={`${pillButtonClass} group min-w-12`}
            >
              <RefreshCw className="size-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </button>
            <ArrowButton size="sm" className="font-bold" onClick={() => setView('doc-create-rx')}>
              {t('doc.createRx')}
            </ArrowButton>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {verificationStatus === 'APPROVED' ? (
            <Sticker tone="lime" className="px-3 py-1 text-sm font-bold">
              <ShieldCheck aria-hidden />
              {t('pro3.doc.dash.verified')}
            </Sticker>
          ) : verificationStatus === 'REJECTED' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-sm font-bold text-destructive">
              <AlertCircle className="size-4" aria-hidden />
              {t('pro3.doc.dash.rejected')}
            </span>
          ) : (
            <Sticker className="px-3 py-1 text-sm font-bold">
              <Clock aria-hidden />
              {t('pro3.doc.dash.pendingVerification')}
            </Sticker>
          )}
          {rating > 0 ? (
            <Sticker className="px-3 py-1 text-sm font-bold">
              <Star className="fill-warning text-warning" aria-hidden />
              {rating.toFixed(1)}
            </Sticker>
          ) : null}
          {safeNum(profile?.experienceYears) > 0 ? (
            <Sticker className="px-3 py-1 text-sm font-bold">{t('pro3.doc.dash.experience', { years: safeNum(profile?.experienceYears) })}</Sticker>
          ) : null}
          {profile?.languages ? (
            <Sticker className="px-3 py-1 text-sm font-bold">
              <Languages aria-hidden />
              {t('pro3.doc.dash.languages', { languages: profile.languages })}
            </Sticker>
          ) : null}
        </div>
      </section>

      {partialError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3">
          <p className="text-base font-semibold text-destructive">{t('fix3.partialLoad')} {partialError}</p>
          <button type="button" onClick={load} disabled={refreshing} aria-busy={refreshing || undefined} className={pillButtonClass}>{t('common.retry')}</button>
        </div>
      )}
      {ashaRed > 0 && (
        <p role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-bold text-destructive">
          {t.plural('fix3.redReferralAlert', ashaRed, { n: ashaRed })}
        </p>
      )}

      {/* Next patient — the one thing that matters right now */}
      {nextPatient ? (
        <section
          aria-label={t('v6.doc.dash.nextPatient')}
          className={`relative overflow-hidden rounded-sheet bg-sw-forest p-5 text-sw-cream sm:p-7 ${riseClass}`}
          style={riseStyle(1)}
        >
          {/* Decorative circles stay faint + behind content: solid lime
              swallowed the cream time/name on phones (part C bug 2). */}
          <span aria-hidden className="absolute -end-28 -top-36 size-64 rounded-full bg-sw-lime/10" />
                    <div className="relative z-10 flex flex-wrap items-center gap-x-8 gap-y-5">
            <div className="min-w-0">
              <p className="text-sm font-bold text-sw-lime">
                {t('v6.doc.dash.nextPatient')} · {+new Date(nextPatient.scheduledAt) < Date.now() - 2 * 60000 ? t('v6.doc.dash.waitingSince', { time: fmtTime(nextPatient.scheduledAt) }) : relTimeLabel(nextPatient.scheduledAt, t)}
              </p>
              <p className="mt-2 text-[36px] font-bold leading-none tracking-[-0.03em] tabular-nums sm:text-[44px]">
                {fmtTime(nextPatient.scheduledAt)}
              </p>
              <p className="mt-3 flex items-center gap-3">
                <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-lime text-base font-bold text-sw-forest">
                  {initials(nextPatient.patient?.user?.name || '') || 'P'}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xl font-bold">
                    {nextPatient.patient?.user?.name || t('pro3.doc.common.patientFallback')}
                  </span>
                  <span className="block truncate text-base text-sw-cream">
                    {nextPatient.reason || t(`appt.status.${nextPatient.status}`) || nextPatient.status}
                  </span>
                </span>
              </p>
            </div>
            <div className="ms-auto flex flex-col items-stretch gap-3 sm:items-end">
              <StatusPill status={nextPatient.status} label={t(`appt.status.${nextPatient.status}`) || nextPatient.status.replace(/_/g, ' ')} />
              <ArrowButton
                variant="lime"
                className="min-h-14 justify-between ps-6 text-base font-bold"
                onClick={() => setView('doc-consult-room', { id: nextPatient.id })}
              >
                {t('pro3.doc.appt.openNextConsult')}
              </ArrowButton>
              {dayTotal > 0 ? (
                <p className="text-base tabular-nums text-sw-cream">
                  {t('v6.doc.dash.dayProgress', { done: dayDone, total: dayTotal })}
                </p>
              ) : null}
            </div>
          </div>
          {dayTotal > 0 ? (
            <div aria-hidden className="relative mt-6 h-2 overflow-hidden rounded-full bg-sw-cream">
              <div
                className="h-full rounded-full bg-sw-lime motion-safe:transition-[width] motion-safe:duration-300"
                style={{ width: `${Math.round((dayDone / dayTotal) * 100)}%` }}
              />
            </div>
          ) : null}
        </section>
      ) : (
        <section
          aria-label={t('pro3.doc.dash.noAppointmentsTitle')}
          className={`mx-auto w-full max-w-3xl ${riseClass}`}
          style={riseStyle(1)}
        >
          <EmptyArt
            kind="calendar"
            className="px-6 py-6 sm:px-10 sm:py-8"
            title={t('pro3.doc.dash.noAppointmentsTitle')}
            sub={t('pro3.doc.dash.noAppointmentsBody')}
            action={
              <ArrowButton className="font-bold" onClick={() => setView('doc-appointments')}>
                {t('doc.allAppointments')}
              </ArrowButton>
            }
          />
        </section>
      )}

      {/* Earnings + consults with real 7-day life */}
      <section aria-label={t('pro3.doc.dash.countsLabel')} className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-4 ${riseClass}`} style={riseStyle(2)}>
        <StatHero
          label={t('doc.earnings')}
          value={<Currency amount={earningsThisMonthPaise} />}
          sub={t('pro3.doc.dash.thisMonth')}
          spark={earningsSpark.some((v) => v > 0) ? earningsSpark : undefined}
          tone="forest"
          icon={<Wallet className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('doc-appointments')} className={pillButtonClass}>{t('common.viewAll')}</button>}
        />
        <StatHero
          label={t('doc.appointments')}
          value={todaysAppointments.length}
          sub={<span aria-live="polite">{queueCaption}</span>}
          spark={consultSpark.some((v) => v > 0) ? consultSpark : undefined}
          tone="mint"
          icon={<CalendarClock className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('doc-appointments')} className={pillButtonClass}>{t('common.viewAll')}</button>}
        />
        <StatHero
          label={t('doc.patients')}
          value={uniquePatients}
          sub={t('v6.doc.dash.patientsSub')}
          tone="cream"
          icon={<Users className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('doc-patients')} className={pillButtonClass}>{t('common.viewAll')}</button>}
        />
        <StatHero
          label={t('doc.prescriptions')}
          value={prescriptions.length}
          sub={rxSub}
          spark={rxSpark.some((v) => v > 0) ? rxSpark : undefined}
          tone="mint"
          icon={<FileText className="size-5" aria-hidden />}
          action={<button type="button" onClick={() => setView('doc-prescriptions')} className={pillButtonClass}>{t('common.viewAll')}</button>}
        />
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        {/* Today's queue as a day timeline + rich rows. When empty the
            hero above already carries the empty state — no duplicate. */}
        {queue.length > 0 ? (
        <div className="min-w-0 xl:col-span-2">
        <SectionCard
          title={todaysAppointments.length > 0 ? t('fix3.queueTodayTitle') : t('fix3.queueUpcoming')}
          eyebrow={queueCaption}
          action={
            <button type="button" onClick={() => setView('doc-appointments')} className={pillButtonClass}>
              {t('common.viewAll')}
              <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
            </button>
          }
        >
          {queue.length === 0 ? (
            <CompactEmpty
              icon={<CalendarClock className="size-6" aria-hidden />}
              title={t('pro3.doc.dash.noAppointmentsTitle')}
              sub={t('pro3.doc.dash.noAppointmentsBody')}
            />
          ) : (
            <>
              <Timeline
                steps={queue.slice(0, 6).map((a, i) => ({
                  label: `${fmtTime(a.scheduledAt)} · ${a.patient?.user?.name || t('pro3.doc.common.patientFallback')}`,
                  sub: a.reason || t(`appt.status.${a.status}`) || a.status,
                  state: a.status === 'IN_PROGRESS' || i === 0 ? 'current' : 'todo',
                }))}
              />
              {queue.length > 6 ? (
                <p className="mt-2 text-sm font-semibold text-sw-muted">{`6 / ${queue.length}`}</p>
              ) : null}
              <div className="mt-4 space-y-2 border-t border-sw-hairline pt-4">
                {queue.map((a) => (
                  <RichRow
                    key={a.id}
                    avatarText={initials(a.patient?.user?.name || '') || 'P'}
                    title={a.patient?.user?.name || t('pro3.doc.common.patientFallback')}
                    sub={a.reason || t(`appt.status.${a.status}`) || a.status}
                    meta={`${fmtTime(a.scheduledAt)} · ${relTimeLabel(a.scheduledAt, t)}`}
                    status={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')}
                    statusTone={a.status === 'IN_PROGRESS' ? 'ok' : 'muted'}
                    chevron
                    onClick={() => setView('doc-consult-room', { id: a.id })}
                  />
                ))}
              </div>
            </>
          )}
        </SectionCard>
        </div>
        ) : null}

        <div className="space-y-4">
          {activity.length > 0 ? (
            <SectionCard title={t('v6.doc.dash.activity')} eyebrow={t('v6.doc.dash.activitySub')}>
              <ActivityFeed items={activity} />
            </SectionCard>
          ) : null}
          {/* Follow-ups: no follow-up model yet — honest empty state. */}
          <SectionCard
            title={t('doc.followUps')}
            eyebrow={t('pro3.doc.dash.followUpsCaption', { count: completedThisMonth })}
          >
            <CompactEmpty
              icon={<Heart className="size-6" aria-hidden />}
              title={t('pro3.doc.dash.followUpsEmptyTitle')}
              sub={t('pro3.doc.dash.followUpsEmptyBody')}
              action={
                <button type="button" onClick={() => setView('doc-appointments')} className={pillButtonClass}>
                  {t('doc.allAppointments')}
                  <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
                </button>
              }
            />
          </SectionCard>
        </div>
      </div>

      {/* Recent prescriptions */}
      <section className={`${cardClass} ${riseClass}`} style={riseStyle(3)}>
        <SectionHead
          title={t('pro3.doc.dash.recentRx')}
          onViewAll={() => setView('doc-prescriptions')}
          viewAllLabel={t('common.viewAll')}
        />
        {prescriptions.length === 0 ? (
          <CompactEmpty
            icon={<Pill className="size-6" aria-hidden />}
            title={t('pro3.doc.dash.noRxTitle')}
            sub={t('pro3.doc.dash.noRxBody')}
            action={
              <button type="button" onClick={() => setView('doc-create-rx')} className={pillButtonClass}>
                {t('doc.createRx')}
                <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
              </button>
            }
          />
        ) : (
          <>
          {prescriptions.length > 6 ? (
            <p className="mb-2 text-sm font-semibold text-sw-muted">{`6 / ${prescriptions.length}`}</p>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {prescriptions.slice(0, 6).map((p) => {
              const itemsCount = (p.items || []).length
              const firstMed = (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly')
              return (
                <RichRow
                  key={p.id}
                  icon={<Pill className="size-5" aria-hidden />}
                  title={firstMed}
                  sub={`${p.patient?.user?.name || t('pro3.doc.common.patientFallback')} · ${t(itemsCount === 1 ? 'pro3.doc.common.itemCountOne' : 'pro3.doc.common.itemCountMany', { count: itemsCount })}`}
                  meta={relTimeLabel(p.issuedAt || p.createdAt, t)}
                  status={t(`rx.status.${p.status}`) || p.status}
                  statusTone={p.status === 'VERIFIED' ? 'ok' : 'muted'}
                  chevron
                  onClick={() => setView('doc-prescriptions', { id: p.id })}
                />
              )
            })}
          </div>
          </>
        )}
      </section>

      {/* ASHA referral queue — laal case upar, status yahin se aage */}
      <DoctorAshaReferrals onRedCount={setAshaRed} />

      <AiOpsPanel variant="doctor" />

      <p className="flex flex-wrap items-center gap-1 text-sm text-sw-muted">
        {loadedAt ? <Freshness updatedAt={loadedAt} /> : null} • {t('pro3.doc.dash.earningsNote')}
      </p>
    </div>
  )
}
