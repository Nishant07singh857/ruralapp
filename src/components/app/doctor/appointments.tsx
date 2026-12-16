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
    <div className={isPro ? 'pro-dense space-y-5 pb-4 text-sw-ink' : 'space-y-4 pb-4 text-sw-ink'}>
      {/* Pane head: count first, next patient, one primary CTA (showcase 05) */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow className="text-[13px] font-extrabold">{t('doc.allAppointments')}</Eyebrow>
            <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <span className="tabular-nums">{upcomingCount}</span>{' '}
              <span className="text-sw-olive">{t('pro3.doc.appt.queueSentence')}</span>
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">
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
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {nextAppt ? (
            <ArrowButton className="font-extrabold" onClick={() => setView('doc-consult-room', { id: nextAppt.id })}>
              {t('pro3.doc.appt.openNextConsult')}
            </ArrowButton>
          ) : null}
          <p className="text-base text-sw-muted">
            {t('pro3.doc.appt.hisaab', { completed: completedCount, total: appointments.length })}
          </p>
        </div>
      </section>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList className="flex h-auto w-full flex-wrap gap-2 overflow-visible border-0 bg-transparent p-0 shadow-none sm:w-fit">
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
              className="min-h-12 flex-1 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold data-[state=active]:border-sw-forest data-[state=active]:bg-sw-forest data-[state=active]:text-sw-cream min-[600px]:px-5 sm:flex-none"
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
                className={`min-w-0 rounded-[22px] border p-[18px] transition-[border-color,background-color] duration-200 ease-out sm:p-5 ${nextAppt && a.id === nextAppt.id ? 'border-sw-olive bg-sw-card shadow-[inset_0_0_0_1px_var(--sw-olive)]' : isUpcoming ? 'border-sw-hairline bg-sw-card hover:border-sw-olive/50' : 'border-sw-hairline bg-sw-sage/60'}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-sw-mint text-base font-extrabold text-sw-forest"
                  >
                    {initials(patientName) || 'P'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-bold text-sw-forest">{patientName}</h2>
                    <p className="mt-0.5 line-clamp-1 text-base text-sw-muted">
                      {a.appointmentCode} • {a.reason || t('pro3.doc.appt.noReason')}
                    </p>
                  </div>
                </div>

                {a.reason ? (
                  <p className="mt-3 text-base leading-relaxed text-sw-muted">“{a.reason}”</p>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Sticker className="px-3 py-1 text-[13px] font-extrabold">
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
                    variant={nextAppt && a.id === nextAppt.id ? 'default' : 'outline'}
                    arrowChip={!!nextAppt && a.id === nextAppt.id}
                    size="sm"
                    className="mt-4 min-h-12 w-full justify-between text-base font-extrabold"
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
                  <p className="mt-4 flex items-center gap-2 rounded-[20px] bg-sw-sage px-4 py-3 text-base text-sw-forest">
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
        <AlertDialogContent className="rounded-[22px] border-sw-hairline bg-sw-card sm:max-w-md">
          <AlertDialogHeader>
            <Eyebrow className="text-[13px] font-extrabold">{t('doc.allAppointments')}</Eyebrow>
            <AlertDialogTitle className="text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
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
