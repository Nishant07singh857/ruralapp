'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  Stethoscope, CalendarClock, Users, FileText, Wallet, ChevronRight,
  ShieldCheck, Star, ClipboardList, Clock, Pill,
  AlertCircle, Languages, RefreshCw,
} from 'lucide-react'
import { Currency, Freshness } from '@/components/app/common/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'
import {
  cardClass, focusRing, initials, pillButtonClass, rowButtonClass, SectionHead, StatusPill,
} from './shared'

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

export function DocDashboard() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)

  const [profile, setProfile] = React.useState<DoctorProfile | null>(null)
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [appointments, setAppointments] = React.useState<Appointment[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [profileRes, rxRes, apptRes] = await Promise.all([
        api.get<{ user: UserProfile }>('/profile'),
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ items: Appointment[] }>('/appointments'),
      ])
      setProfile(profileRes?.user?.doctor || null)
      setPrescriptions(rxRes?.items || [])
      setAppointments(apptRes?.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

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
  const rating = profile?.rating ?? 0
  const verificationStatus = profile?.verificationStatus || 'PENDING'
  const uniquePatients = new Set(prescriptions.map((p) => p.patient?.id).filter(Boolean)).size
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
            when: new Date(upcomingAppointments[0].scheduledAt).toLocaleString(),
          })
        : t('pro3.doc.dash.queueNone')

  // Action counts, not vanity KPIs: every tile opens its working list.
  const stats: {
    label: string
    caption?: string
    value: React.ReactNode
    icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
    action: () => void
  }[] = [
    {
      label: t('doc.appointments'),
      value: todaysAppointments.length,
      icon: CalendarClock,
      action: () => setView('doc-appointments'),
    },
    {
      label: t('doc.patients'),
      value: uniquePatients || prescriptions.length,
      icon: Users,
      action: () => setView('doc-patients'),
    },
    {
      label: t('doc.prescriptions'),
      value: prescriptions.length,
      icon: FileText,
      action: () => setView('doc-prescriptions'),
    },
    {
      label: t('doc.earnings'),
      caption: t('pro3.doc.dash.thisMonth'),
      value: <Currency amount={earningsThisMonthPaise} />,
      icon: Wallet,
      action: () => setView('doc-appointments'),
    },
    {
      // No follow-up model exists yet; show the real completed count
      // instead of inventing follow-ups (honest empty state below).
      label: t('pro3.doc.dash.completedThisMonth'),
      value: completedThisMonth,
      icon: ClipboardList,
      action: () => setView('doc-appointments'),
    },
  ]


  return (
    <div className="space-y-4 pb-4 text-sw-ink sm:space-y-6">
      {/* Pane head (showcase 05 laptop) */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span
              aria-hidden
              className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-forest text-lg font-extrabold text-sw-lime"
            >
              {initials(doctorName) || 'D'}
            </span>
            <div className="min-w-0">
              <Eyebrow className="text-[13px] font-extrabold">{t('pro3.doc.dash.eyebrow')}</Eyebrow>
              <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] break-words text-sw-forest">
                {doctorName}{' '}
                <span className="text-sw-olive">{t('pro3.doc.dash.accent')}</span>
              </h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-base text-sw-muted">
                <Stethoscope className="size-5 shrink-0 text-sw-forest" aria-hidden />
                {specialty}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={load}
              aria-label={t('common.refresh')}
              className={`${pillButtonClass} group min-w-12`}
            >
              <RefreshCw className="size-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </button>
            <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-create-rx')}>
              {t('doc.createRx')}
            </ArrowButton>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {verificationStatus === 'APPROVED' ? (
            <Sticker tone="lime" className="px-3 py-1 text-[13px] font-extrabold">
              <ShieldCheck aria-hidden />
              {t('pro3.doc.dash.verified')}
            </Sticker>
          ) : verificationStatus === 'REJECTED' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-[13px] font-extrabold text-destructive">
              <AlertCircle className="size-4" aria-hidden />
              {t('pro3.doc.dash.rejected')}
            </span>
          ) : (
            <Sticker className="px-3 py-1 text-[13px] font-extrabold">
              <Clock aria-hidden />
              {t('pro3.doc.dash.pendingVerification')}
            </Sticker>
          )}
          {rating > 0 ? (
            <Sticker className="px-3 py-1 text-[13px] font-extrabold">
              <Star className="fill-warning text-warning" aria-hidden />
              {rating.toFixed(1)}
            </Sticker>
          ) : null}
          {profile?.experienceYears ? (
            <Sticker className="px-3 py-1 text-[13px] font-extrabold">{t('pro3.doc.dash.experience', { years: profile.experienceYears })}</Sticker>
          ) : null}
          {profile?.languages ? (
            <Sticker className="px-3 py-1 text-[13px] font-extrabold">
              <Languages aria-hidden />
              {t('pro3.doc.dash.languages', { languages: profile.languages })}
            </Sticker>
          ) : null}
        </div>
      </section>

      {/* KPI ledger strip — hairline cells, hero numeral first (showcase 05) */}
      <section aria-label={t('pro3.doc.dash.countsLabel')} className="overflow-hidden rounded-[22px] border border-sw-hairline bg-sw-card">
        <div className="grid grid-cols-2 gap-px bg-sw-hairline sm:grid-cols-3 xl:grid-cols-5">
          {stats.map((s, i) => (
            <button
              key={s.label}
              type="button"
              onClick={s.action}
              className={`min-w-0 bg-sw-card p-4 text-start transition-[background-color,transform] duration-200 ease-out hover:bg-sw-sage motion-safe:active:scale-[0.99] ${focusRing} focus-visible:ring-inset`}
            >
              <span className="flex items-center gap-1.5 break-words text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted">
                <s.icon className="size-4 shrink-0 text-sw-olive" aria-hidden />
                {s.label}
              </span>
              <span className={`mt-1 block break-words font-extrabold leading-[1.15] tracking-[-0.02em] text-sw-forest tabular-nums ${i === 0 ? 'text-[36px]' : 'text-[28px]'}`}>
                {s.value}
              </span>
              {s.caption ? <span className="mt-0.5 block text-sm font-semibold text-sw-muted">{s.caption}</span> : null}
            </button>
          ))}
        </div>
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        {/* Aaj ki queue — centre of the dashboard */}
        <section className={`${cardClass} xl:col-span-2`}>
          <SectionHead
            title={t('doc.appointments')}
            caption={queueCaption}
            onViewAll={() => setView('doc-appointments')}
            viewAllLabel={t('common.viewAll')}
          />
          {queue.length === 0 ? (
            <DesignEmptyState
              icon={<CalendarClock />}
              title={t('pro3.doc.dash.noAppointmentsTitle')}
              description={t('pro3.doc.dash.noAppointmentsBody')}
              className="border-0 bg-sw-sage"
              action={
                <button
                  type="button"
                  onClick={() => setView('doc-appointments')}
                  className={pillButtonClass}
                >
                  {t('doc.allAppointments')}
                  <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
                </button>
              }
            />
          ) : (
            <>
              <ol className="divide-y divide-sw-hairline">
                {queue.map((a, i) => (
                  <li key={a.id} className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] px-2 py-4 transition-[background-color] duration-200 ease-out hover:bg-sw-sage ${i === 0 ? 'border border-sw-olive shadow-[inset_0_0_0_1px_var(--sw-olive)]' : ''}`}>
                    <span className="w-[76px] shrink-0 text-base font-extrabold tabular-nums text-sw-forest">
                      {new Date(a.scheduledAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                    </span>
                    <span aria-hidden className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-extrabold text-sw-forest">
                      {initials(a.patient?.user?.name || '') || 'P'}
                    </span>
                    <span className="min-w-[140px] flex-1">
                      <span className="block truncate text-lg font-bold text-sw-forest">
                        {a.patient?.user?.name || t('pro3.doc.common.patientFallback')}
                      </span>
                      <span className="mt-0.5 line-clamp-1 block text-base text-sw-muted">
                        {a.reason || t(`appt.status.${a.status}`) || a.status}
                      </span>
                    </span>
                    <StatusPill status={a.status} label={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')} />
                    <ArrowButton size="sm" className="font-extrabold" onClick={() => setView('doc-consult-room', { id: a.id })}>
                      {t('pro3.doc.appt.openNextConsult')}
                    </ArrowButton>
                  </li>
                ))}
              </ol>
              <div className="mt-5 border-t border-sw-hairline pt-5">
                <ArrowButton onClick={() => setView('doc-appointments')} className="w-full sm:w-auto">
                  {t('doc.allAppointments')}
                </ArrowButton>
              </div>
            </>
          )}
        </section>

        <div className="space-y-4">
          {/* Follow-ups: no follow-up model yet — honest empty state,
              never invented patients (final-audit). */}
          <section className={cardClass}>
            <SectionHead
              title={t('doc.followUps')}
              caption={t('pro3.doc.dash.followUpsCaption', { count: completedThisMonth })}
            />
            <div className="rounded-[20px] bg-sw-sage px-5 py-6 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-sw-card text-sw-forest">
                <ClipboardList className="size-7" aria-hidden />
              </span>
              <p className="mt-3 text-lg font-bold text-sw-forest">
                {t('pro3.doc.dash.followUpsEmptyTitle')}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-base leading-relaxed text-sw-muted">
                {t('pro3.doc.dash.followUpsEmptyBody')}
              </p>
              <button
                type="button"
                onClick={() => setView('doc-appointments')}
                className={`${pillButtonClass} mt-4`}
              >
                {t('doc.allAppointments')}
                <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Recent prescriptions */}
      <section className={cardClass}>
        <SectionHead
          title={t('pro3.doc.dash.recentRx')}
          onViewAll={() => setView('doc-prescriptions')}
          viewAllLabel={t('common.viewAll')}
        />
        {prescriptions.length === 0 ? (
          <DesignEmptyState
            icon={<FileText />}
            title={t('pro3.doc.dash.noRxTitle')}
            description={t('pro3.doc.dash.noRxBody')}
            className="border-0 bg-sw-sage"
            action={
              <button
                type="button"
                onClick={() => setView('doc-create-rx')}
                className={pillButtonClass}
              >
                {t('doc.createRx')}
                <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
              </button>
            }
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {prescriptions.slice(0, 6).map((p) => {
              const itemsCount = (p.items || []).length
              const firstMed = (p.items || [])[0]?.medicineName || t('pro3.doc.common.documentOnly')
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setView('doc-prescriptions', { id: p.id })}
                  className={rowButtonClass}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-lg font-bold text-sw-forest">
                      <Pill className="size-5 shrink-0 text-sw-olive" aria-hidden />
                      <span className="truncate">{firstMed}</span>
                    </span>
                    <StatusPill
                      status={p.status}
                      label={t(`rx.status.${p.status}`) || p.status}
                    />
                  </span>
                  <span className="mt-1.5 block truncate text-base text-sw-muted">
                    {p.patient?.user?.name || t('pro3.doc.common.patientFallback')} •{' '}
                    {t(
                      itemsCount === 1
                        ? 'pro3.doc.common.itemCountOne'
                        : 'pro3.doc.common.itemCountMany',
                      { count: itemsCount },
                    )}
                  </span>
                  <span className="mt-3 flex items-center gap-1.5 border-t border-sw-hairline pt-3 text-sm text-sw-muted">
                    <Clock className="size-4" aria-hidden />
                    {p.issuedAt
                      ? new Date(p.issuedAt).toLocaleDateString()
                      : new Date(p.createdAt).toLocaleDateString()}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      <AiOpsPanel variant="doctor" />

      <p className="flex flex-wrap items-center gap-1 text-sm text-sw-muted">
        <Freshness updatedAt={new Date().toISOString()} /> • {t('pro3.doc.dash.earningsNote')}
      </p>
    </div>
  )
}
