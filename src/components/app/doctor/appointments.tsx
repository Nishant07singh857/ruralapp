'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useDoctorAppointments } from '@/lib/query/hooks'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Calendar, Clock, Video, Phone, MessageSquare,
  Loader2, X, CheckCircle2, PlayCircle, FileText,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  EmptyState as DesignEmptyState,
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { useUiMode, ProToolbar, ProBarChart } from '@/components/app/common/pro-mode'
import { applyProFilter, countBy, statusOptions, type ProSort } from '@/lib/ui-mode'
import { cardClass, initials, RefreshPill, StatusPill } from './shared'


interface Appointment {
  id: string
  appointmentCode: string
  scheduledAt: string
  durationMin: number
  type: string
  status: string
  reason: string | null
  notes: string | null
  fee: number
  paymentStatus: string
  meetingLink: string | null
  prescriptionId: string | null
  patient?: { id: string; user: { name: string } }
  doctor?: { id: string; specialty: string; user: { name: string } }
}

const UPCOMING = ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS']
const PAST = ['COMPLETED', 'CANCELLED', 'NO_SHOW']

function typeIcon(type: string) {
  if (type === 'AUDIO') return Phone
  if (type === 'CHAT') return MessageSquare
  return Video
}

export function DocAppointmentsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const appointmentsQuery = useDoctorAppointments<{ items: Appointment[] }>()
  const appointments = appointmentsQuery.data?.items ?? []
  const loading = appointmentsQuery.isLoading
  const error = appointmentsQuery.error ? (appointmentsQuery.error as Error).message : null
  const [filter, setFilter] = React.useState<'all' | 'upcoming' | 'past'>('upcoming')
  const [actioning, setActioning] = React.useState<string>('')
  const [cancelTarget, setCancelTarget] = React.useState<Appointment | null>(null)
  const [cancelling, setCancelling] = React.useState(false)
  const { isPro } = useUiMode()
  const [proQuery, setProQuery] = React.useState('')
  const [proStatus, setProStatus] = React.useState('all')
  const [proSort, setProSort] = React.useState<ProSort>('newest')


  const load = React.useCallback(() => { void appointmentsQuery.refetch() }, [appointmentsQuery])

  const updateStatus = async (appt: Appointment, status: string) => {
    setActioning(appt.id)
    try {
      await api.patch<{ appointment: Appointment }>(`/appointments/${appt.id}`, { status })
      toast.success(t('pro3.doc.appt.statusUpdated', {
        status: t(`appt.status.${status}`) || status.toLowerCase().replace(/_/g, ' '),
      }))
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setActioning('')
    }
  }

  const handleCancel = async () => {
    if (!cancelTarget) return
    setCancelling(true)
    try {
      await api.post<{ appointment: Appointment }>(`/appointments/${cancelTarget.id}/cancel`, {})
      toast.success(t('appt.cancelled'))
      setCancelTarget(null)
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setCancelling(false)
    }
  }

  const baseFiltered = appointments.filter((a) => {
    if (filter === 'upcoming') return UPCOMING.includes(a.status)
    if (filter === 'past') return PAST.includes(a.status)
    return true
  })
  const filtered = isPro
    ? applyProFilter(baseFiltered, { query: proQuery, status: proStatus, sort: proSort,
        text: (a) => `${a.patient?.user.name ?? ''} ${a.appointmentCode} ${a.reason ?? ''} ${a.type}`,
        statusOf: (a) => a.status, dateOf: (a) => a.scheduledAt, nameOf: (a) => a.patient?.user.name ?? '' })
    : baseFiltered
  const upcomingCount = appointments.filter((a) => UPCOMING.includes(a.status)).length
  const completedCount = appointments.filter((a) => a.status === 'COMPLETED').length
  const nextAppt = appointments.filter((a) => UPCOMING.includes(a.status))
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))[0]

  return (
    <div className={isPro ? 'pro-dense space-y-5 pb-4 text-sw-ink' : 'space-y-6 pb-4 text-sw-ink'}>
      {/* Queue hero on mint: big count first, next patient, one primary CTA */}
      <section className="rounded-[2rem] bg-sw-mint p-5 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow className="text-sw-forest">{t('doc.allAppointments')}</Eyebrow>
            <h1 className="mt-2 text-4xl font-medium leading-[1.12] tracking-tight text-sw-forest sm:text-5xl">
              <span className="tabular-nums">{upcomingCount}</span>{' '}
              <span className="text-sw-forest underline decoration-sw-lime decoration-[0.14em] underline-offset-8">{t('pro3.doc.appt.queueSentence')}</span>
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-relaxed text-sw-muted sm:text-lg">
              {nextAppt
                ? t('pro3.doc.appt.nextPatient', {
                    name: nextAppt.patient?.user.name ?? t('pro3.doc.common.patientFallback'),
                    when: new Date(nextAppt.scheduledAt).toLocaleString('en-IN', {
                      day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
                    }),
                  })
                : t('pro3.doc.appt.noUpcoming')}
            </p>
          </div>
          <RefreshPill onClick={load} label={t('common.refresh')} />
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-sw-hairline pt-5">
          {nextAppt ? (
            <ArrowButton onClick={() => setView('doc-consult-room', { id: nextAppt.id })}>
              {t('pro3.doc.appt.openNextConsult')}
            </ArrowButton>
          ) : null}
          <p className="text-base text-sw-muted">
            {t('pro3.doc.appt.hisaab', { completed: completedCount, total: appointments.length })}
          </p>
        </div>
      </section>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList className="w-full border-sw-hairline bg-sw-sage sm:w-fit">
          {(
            [
              ['upcoming', t('appt.upcoming')],
              ['past', t('appt.past')],
              ['all', t('appt.all')],
            ] as const
          ).map(([value, label]) => (
            <TabsTrigger
              key={value}
              value={value}
              className="min-h-12 flex-1 px-3 text-base data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream min-[600px]:px-5 sm:flex-none"
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {isPro && (
        <div className={cardClass}>
          <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
            statuses={statusOptions(appointments, (a) => a.status)} sort={proSort} onSort={setProSort}
            count={filtered.length} total={appointments.length} placeholder={t('pro3.doc.appt.proSearchPlaceholder')} />
        </div>
      )}
      {isPro && (
        <div className={cardClass}>
          <ProBarChart title={t('pro3.doc.appt.proChartTitle')} data={countBy(appointments, (a) => a.status)} />
        </div>
      )}

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <DesignEmptyState
          icon={<Calendar />}
          title={t('appt.empty')}
          description={t('pro3.doc.appt.emptyBody')}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((a) => {
            const Icon = typeIcon(a.type)
            const dt = new Date(a.scheduledAt)
            const isUpcoming = UPCOMING.includes(a.status)
            const canConfirm = a.status === 'SCHEDULED'
            const canStart = a.status === 'CONFIRMED'
            const canComplete = a.status === 'IN_PROGRESS'
            const canCancel = UPCOMING.includes(a.status)
            const canCreateRx = a.status === 'COMPLETED' && !a.prescriptionId
            const patientName = a.patient?.user?.name || t('pro3.doc.common.patientFallback')
            return (
              <article
                key={a.id}
                className={`rounded-[1.75rem] border border-sw-hairline p-5 transition-[border-color,box-shadow] hover:border-sw-olive/50 hover:shadow-[0_12px_32px_-16px_rgb(11_61_42/0.25)] sm:p-6 ${isUpcoming ? 'bg-sw-card' : 'bg-sw-sage/60'}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-semibold text-sw-forest"
                  >
                    {initials(patientName) || 'P'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-semibold text-sw-forest">{patientName}</h2>
                    <p className="mt-0.5 line-clamp-1 text-base text-sw-muted">
                      {a.appointmentCode} • {a.reason || t('pro3.doc.appt.noReason')}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Sticker>
                    <Icon aria-hidden />
                    {t(`appt.type.${a.type}`) || a.type.toLowerCase()}
                  </Sticker>
                  <StatusPill
                    status={a.status}
                    label={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')}
                  />
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-sw-hairline pt-4 text-base text-sw-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="size-5 text-sw-olive" aria-hidden />
                    {dt.toLocaleDateString()}
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="size-5 text-sw-olive" aria-hidden />
                    {dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  <span className="font-semibold text-sw-forest">
                    <Currency amount={a.fee} />
                    <span className="font-normal text-sw-muted"> • {a.paymentStatus === 'PAID' ? t('prov2.doc.paymentPaid') : a.paymentStatus === 'FAILED' ? t('prov2.doc.paymentFailed') : a.paymentStatus === 'PENDING' ? t('prov2.doc.paymentPending') : a.paymentStatus}</span>
                  </span>
                </div>

                {a.status !== 'CANCELLED' && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4 min-h-12 w-full text-base"
                    onClick={() => setView('doc-consult-room', { id: a.id })}
                  >
                    <Video className="size-5" aria-hidden />
                    {t('pro3.doc.appt.openConsultRoom')}
                  </Button>
                )}

                {(canConfirm || canStart || canComplete || canCancel || canCreateRx) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canConfirm && (
                      <Button
                        size="sm"
                        onClick={() => updateStatus(a, 'CONFIRMED')}
                        disabled={actioning === a.id}
                      >
                        {actioning === a.id ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}
                        {t('doc.confirm')}
                      </Button>
                    )}
                    {canStart && (
                      <Button
                        size="sm"
                        onClick={() => updateStatus(a, 'IN_PROGRESS')}
                        disabled={actioning === a.id}
                      >
                        {actioning === a.id ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <PlayCircle className="size-5" aria-hidden />}
                        {t('doc.startConsultation')}
                      </Button>
                    )}
                    {canComplete && (
                      <Button
                        size="sm"
                        onClick={() => updateStatus(a, 'COMPLETED')}
                        disabled={actioning === a.id}
                      >
                        {actioning === a.id ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}
                        {t('doc.completeConsultation')}
                      </Button>
                    )}
                    {canCreateRx && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setView('doc-create-rx', { patientId: a.patient?.id || '' })}
                      >
                        <FileText className="size-5" aria-hidden />
                        {t('doc.createRxForAppt')}
                      </Button>
                    )}
                    {canCancel && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="ms-auto text-destructive hover:bg-destructive/10"
                        onClick={() => setCancelTarget(a)}
                        disabled={actioning === a.id}
                      >
                        <X className="size-5" aria-hidden />
                        {t('doc.cancel')}
                      </Button>
                    )}
                  </div>
                )}

                {a.prescriptionId && a.status === 'COMPLETED' && (
                  <p className="mt-4 flex items-center gap-2 rounded-[1.25rem] bg-sw-sage px-4 py-3 text-base text-sw-forest">
                    <CheckCircle2 className="size-5 shrink-0 text-sw-olive" aria-hidden />
                    {t('pro3.doc.appt.rxCreated', { prescriptions: t('doc.prescriptions') })}
                  </p>
                )}
              </article>
            )
          })}
        </div>
      )}

      {/* Cancel confirmation */}
      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <AlertDialogContent className="rounded-[1.75rem] border-sw-hairline bg-sw-card sm:max-w-md">
          <AlertDialogHeader>
            <Eyebrow>{t('doc.allAppointments')}</Eyebrow>
            <AlertDialogTitle className="text-2xl font-medium tracking-tight text-sw-forest">
              {t('doc.cancel')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pro3.doc.appt.cancelConfirm', {
                code: cancelTarget?.appointmentCode || '',
                name: cancelTarget?.patient?.user?.name || t('pro3.doc.appt.patientLower'),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling} className="min-h-12 rounded-full px-5 text-base">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleCancel()
              }}
              disabled={cancelling}
              className="min-h-12 rounded-full bg-destructive px-5 text-base text-destructive-foreground hover:opacity-90"
            >
              {cancelling ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
              {t('doc.cancel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
