'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import {
  Stethoscope, CalendarClock, Users, FileText, Wallet, ChevronRight,
  ShieldCheck, Star, PlusCircle, ClipboardList, Clock, Pill, ArrowUpRight,
  AlertCircle, Languages,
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

  const quickActions = [
    {
      icon: PlusCircle,
      label: t('doc.createRx'),
      desc: t('pro3.doc.dash.createRxDesc'),
      action: () => setView('doc-create-rx'),
    },
    {
      icon: Users,
      label: t('doc.patients'),
      desc: t('pro3.doc.dash.patientsDesc'),
      action: () => setView('doc-patients'),
    },
    {
      icon: FileText,
      label: t('doc.prescriptions'),
      desc: t('pro3.doc.dash.prescriptionsDesc'),
      action: () => setView('doc-prescriptions'),
    },
    {
      icon: ClipboardList,
      label: t('pro3.doc.dash.renewRx'),
      desc: t('pro3.doc.dash.renewRxDesc'),
      action: () => setView('doc-create-rx'),
    },
  ]

  return (
    <div className="space-y-6 pb-4 text-sw-ink sm:space-y-8">
      {/* Doctor hero on mint */}
      <section className="rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <span
              aria-hidden
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-forest text-lg font-semibold text-sw-lime"
            >
              {initials(doctorName) || 'D'}
            </span>
            <div className="min-w-0">
              <Eyebrow>{t('pro3.doc.dash.eyebrow')}</Eyebrow>
              <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight break-words text-sw-forest sm:text-5xl">
                {doctorName}{' '}
                <span className="text-sw-olive">{t('pro3.doc.dash.accent')}</span>
              </h1>
              <p className="mt-3 flex items-center gap-2 text-lg text-sw-muted">
                <Stethoscope className="size-5 shrink-0 text-sw-olive" aria-hidden />
                {specialty}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            aria-label={t('common.refresh')}
            className={pillButtonClass}
          >
            {t('common.refresh')}
          </button>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {verificationStatus === 'APPROVED' ? (
            <Sticker tone="lime">
              <ShieldCheck aria-hidden />
              {t('pro3.doc.dash.verified')}
            </Sticker>
          ) : verificationStatus === 'REJECTED' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3.5 py-1.5 text-sm font-semibold text-destructive">
              <AlertCircle className="size-4" aria-hidden />
              {t('pro3.doc.dash.rejected')}
            </span>
          ) : (
            <Sticker>
              <Clock aria-hidden />
              {t('pro3.doc.dash.pendingVerification')}
            </Sticker>
          )}
          {rating > 0 ? (
            <Sticker>
              <Star className="fill-warning text-warning" aria-hidden />
              {rating.toFixed(1)}
            </Sticker>
          ) : null}
          {profile?.experienceYears ? (
            <Sticker>{t('pro3.doc.dash.experience', { years: profile.experienceYears })}</Sticker>
          ) : null}
          {profile?.languages ? (
            <Sticker>
              <Languages aria-hidden />
              {t('pro3.doc.dash.languages', { languages: profile.languages })}
            </Sticker>
          ) : null}
        </div>
      </section>

      {/* Action counts */}
      <section aria-label={t('pro3.doc.dash.countsLabel')}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {stats.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={s.action}
              className={`group flex min-h-36 flex-col rounded-[1.75rem] border border-sw-hairline bg-sw-card p-5 text-start transition-colors hover:bg-sw-sage ${focusRing}`}
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <s.icon className="size-6" aria-hidden />
              </span>
              <span className="mt-4 text-4xl font-medium tracking-tight text-sw-forest tabular-nums">
                {s.value}
              </span>
              <span className="mt-1 text-base leading-snug text-sw-muted">
                {s.label}
                {s.caption ? <span className="block text-sm">{s.caption}</span> : null}
              </span>
              <span
                aria-hidden
                className="mt-auto flex size-10 items-center justify-center self-end rounded-full bg-sw-sage text-sw-forest transition-colors group-hover:bg-sw-lime"
              >
                <ArrowUpRight className="size-5 rtl:-scale-x-100" />
              </span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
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
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => setView('doc-appointments')}
                      className={`flex w-full items-center gap-4 rounded-[1.25rem] px-2 py-4 text-start transition-colors hover:bg-sw-sage ${focusRing}`}
                    >
                      <span
                        aria-hidden
                        className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-xl font-semibold text-sw-forest tabular-nums"
                      >
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-lg font-semibold text-sw-forest">
                          {a.patient?.user?.name || t('pro3.doc.common.patientFallback')}
                        </span>
                        <span className="mt-0.5 line-clamp-1 block text-base text-sw-muted">
                          {a.reason || t(`appt.status.${a.status}`) || a.status}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-sage px-3 py-1 text-sm font-semibold text-sw-forest tabular-nums">
                          <Clock className="size-4" aria-hidden />
                          {new Date(a.scheduledAt).toLocaleTimeString([], {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </span>
                        <StatusPill
                          status={a.status}
                          label={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')}
                        />
                      </span>
                    </button>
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

        <div className="space-y-6">
          {/* Quick actions */}
          <section className={cardClass}>
            <SectionHead
              title={t('pro3.doc.dash.quickActions')}
              caption={t('pro3.doc.dash.quickActionsCaption')}
            />
            <div className="space-y-3">
              {quickActions.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  onClick={a.action}
                  aria-label={a.label}
                  className={`${rowButtonClass} flex min-h-16 items-center gap-3`}
                >
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                    <a.icon className="size-6" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-semibold text-sw-forest">
                      {a.label}
                    </span>
                    <span className="block truncate text-base text-sw-muted">{a.desc}</span>
                  </span>
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest"
                  >
                    <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* Follow-ups: no follow-up model yet — honest empty state,
              never invented patients (final-audit). */}
          <section className={cardClass}>
            <SectionHead
              title={t('doc.followUps')}
              caption={t('pro3.doc.dash.followUpsCaption', { count: completedThisMonth })}
            />
            <div className="rounded-[1.25rem] bg-sw-sage px-5 py-6 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-sw-card text-sw-forest">
                <ClipboardList className="size-7" aria-hidden />
              </span>
              <p className="mt-3 text-lg font-semibold text-sw-forest">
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
                    <span className="flex min-w-0 items-center gap-2 text-lg font-semibold text-sw-forest">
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
