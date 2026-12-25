'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useDoctorAppointments } from '@/lib/query/hooks'
import { Button } from '@/components/ui/button'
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
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { ListToolbar } from '@/components/app/common/list-tools'
import { applyListFilter, type ListSort } from '@/lib/list-tools'
import { cardClass, dateLocale, fmtDate, fmtTime, initials, RefreshPill, relTimeLabel, riseClass, StatusPill, useInFlightGuard } from './shared'
import { Segmented } from '@/components/design/segmented'
import { EmptyArt } from '@/components/design/empty-art'
import { Timeline } from '@/components/design/timeline'
import { SectionCard } from '@/components/design/section-card'
import { friendlyError } from '@/lib/friendly-error'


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
  const appointments = (appointmentsQuery.data?.items ?? []).filter(Boolean)
  const loading = appointmentsQuery.isLoading
  const error = appointmentsQuery.error ? friendlyError(appointmentsQuery.error) : null
  const [filter, setFilter] = React.useState<'all' | 'todo' | 'past'>('todo')
  const [actioning, setActioning] = React.useState<string>('')
  const [cancelTarget, setCancelTarget] = React.useState<Appointment | null>(null)
  const [cancelling, setCancelling] = React.useState(false)
  const [completeTarget, setCompleteTarget] = React.useState<Appointment | null>(null)
  const [listQuery, setListQuery] = React.useState('')
  const [listSort, setListSort] = React.useState<ListSort>('newest')
  const guard = useInFlightGuard()


  const load = React.useCallback(() => { void appointmentsQuery.refetch() }, [appointmentsQuery])

  const updateStatus = async (appt: Appointment, status: string) => {
    if (!guard.acquire(`appt:${appt.id}`)) return
    setActioning(appt.id)
    try {
      await api.patch<{ appointment: Appointment }>(`/appointments/${appt.id}`, { status })
      toast.success(t('pro3.doc.appt.statusUpdated', {
        status: t(`appt.status.${status}`) || status.toLowerCase().replace(/_/g, ' '),
      }))
      load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.release(`appt:${appt.id}`)
      setActioning('')
    }
  }

  const handleCancel = async () => {
    if (!cancelTarget || !guard.acquire(`cancel:${cancelTarget.id}`)) return
    setCancelling(true)
    try {
      await api.post<{ appointment: Appointment }>(`/appointments/${cancelTarget.id}/cancel`, {})
      toast.success(t('appt.cancelled'))
      setCancelTarget(null)
      load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.release(`cancel:${cancelTarget.id}`)
      setCancelling(false)
    }
  }

  const baseFiltered = appointments.filter((a) => {
    if (filter === 'todo') return UPCOMING.includes(a.status)
    if (filter === 'past') return PAST.includes(a.status)
    return true
  })
  const filtered = applyListFilter(baseFiltered, { query: listQuery, status: 'all', sort: listSort,
        text: (a) => `${a.patient?.user?.name ?? ''} ${a.appointmentCode ?? ''} ${a.reason ?? ''} ${a.type ?? ''}`,
        statusOf: (a) => a.status, dateOf: (a) => a.scheduledAt, nameOf: (a) => a.patient?.user?.name ?? '' })
  const upcomingCount = appointments.filter((a) => UPCOMING.includes(a.status)).length
  const completedCount = appointments.filter((a) => a.status === 'COMPLETED').length
  const pastCount = appointments.filter((a) => PAST.includes(a.status)).length
  const todayQueue = appointments
    .filter((a) => UPCOMING.includes(a.status) && new Date(a.scheduledAt).toDateString() === new Date().toDateString())
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))
  const nextAppt = appointments
    .filter((a) => a.status === 'IN_PROGRESS' || (UPCOMING.includes(a.status) && +new Date(a.scheduledAt) >= Date.now() - 30 * 60000))
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))[0]
  const overdueCount = appointments.filter(
    (a) => ['SCHEDULED', 'CONFIRMED'].includes(a.status) && +new Date(a.scheduledAt) < Date.now() - 30 * 60000,
  ).length

  return (
    <div className="dense-stack space-y-5 pb-28 text-sw-ink min-[600px]:pb-4">
      {/* Pane head: count first, next patient, one primary CTA (showcase 05) */}
      <section>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <Eyebrow className="text-sm font-bold">{t('doc.allAppointments')}</Eyebrow>
            <h1 className="mt-2 text-[1.75rem] font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
              {upcomingCount === 0 ? (
                <span className="text-sw-olive">{t('pro3.doc.appt.queueClear')}</span>
              ) : (
                <>
                  <span className="tabular-nums">{upcomingCount}</span>{' '}
                  <span className="text-sw-olive">{t('pro3.doc.appt.queueSentence')}</span>
                </>
              )}
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">
              {nextAppt
                ? t('pro3.doc.appt.nextPatient', {
                    name: nextAppt.patient?.user?.name ?? t('pro3.doc.common.patientFallback'),
                    when: new Date(nextAppt.scheduledAt).toLocaleString(dateLocale(), {
                      day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
                    }),
                  })
                : t('pro3.doc.appt.noUpcoming')}
            </p>
          </div>
          <RefreshPill onClick={load} label={t('common.refresh')} busy={loading || appointmentsQuery.isFetching} />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {nextAppt ? (
            <ArrowButton className="font-bold" onClick={() => setView('doc-consult-room', { id: nextAppt.id })}>
              {t('pro3.doc.appt.openNextConsult')}
            </ArrowButton>
          ) : null}
          {appointments.length > 0 ? (
            <p className="text-base text-sw-muted">
              {t('pro3.doc.appt.hisaab', { completed: completedCount, total: appointments.length })}
            </p>
          ) : null}
        </div>
      </section>

      <Segmented
        options={[
          { value: 'todo', label: t('appt.upcoming'), badge: upcomingCount },
          { value: 'past', label: t('appt.past'), badge: pastCount },
          { value: 'all', label: t('appt.all'), badge: appointments.length },
        ]}
        value={filter}
        onChange={(v) => setFilter(v as 'all' | 'todo' | 'past')}
      />

      {filter !== 'past' && todayQueue.length > 0 && !loading && !error ? (
        <SectionCard title={t('v6.doc.appt.todayTimeline')} eyebrow={`${t('v6.doc.appt.todayTimelineSub', { n: todayQueue.length })}${todayQueue.length > 8 ? ` · 8 / ${todayQueue.length}` : ''}`}>
          <Timeline
            steps={todayQueue.slice(0, 8).map((a, i) => ({
              label: `${fmtTime(a.scheduledAt)} · ${a.patient?.user?.name || t('pro3.doc.common.patientFallback')}`,
              sub: `${relTimeLabel(a.scheduledAt, t)}${a.reason ? ` · ${a.reason}` : ''}`,
              state: a.status === 'IN_PROGRESS' || i === 0 ? 'current' : 'todo',
            }))}
          />
        </SectionCard>
      ) : null}

      <div className={cardClass}>
          {/* Segmented above is the scope filter; no second Status select. */}
          <ListToolbar query={listQuery} onQuery={setListQuery} sort={listSort} onSort={setListSort}
            count={filtered.length} total={baseFiltered.length} placeholder={t('pro3.doc.appt.proSearchPlaceholder')} />
        </div>
      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : filtered.length === 0 ? (
        <EmptyArt
          kind="calendar"
          title={t('appt.empty')}
          sub={t('pro3.doc.appt.emptyBody')}
          action={filter !== 'all' ? (
            <button type="button" onClick={() => { setFilter('all'); setListQuery('') }} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">
              {listQuery ? t('v6.doc.common.clearSearch') : t('appt.all')}
            </button>
          ) : undefined}
        />
      ) : (
        <div className="space-y-6">
          {(() => {
            const groups: { key: string; label: string; rows: Appointment[] }[] = []
            const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
            const today0 = startOfDay(new Date())
            for (const a of filtered) {
              const day = startOfDay(new Date(a.scheduledAt))
              const diff = Math.round((day - today0) / 86400000)
              const key = diff < 0 ? 'past' : diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff <= 7 ? 'week' : 'later'
              const label = key === 'past' ? t('fix3.dayPast') : key === 'today' ? t('fix3.dayToday') : key === 'tomorrow' ? t('fix3.dayTomorrow') : key === 'week' ? t('fix3.dayThisWeek') : t('fix3.dayLater')
              let g = groups.find((x) => x.key === key)
              if (!g) { g = { key, label, rows: [] }; groups.push(g) }
              g.rows.push(a)
            }
            const order = ['today', 'tomorrow', 'week', 'later', 'past']
            groups.sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key))
            return groups.map((g) => (
              <section key={g.key} aria-label={g.label}>
                <h2 className="mb-3 text-xl font-semibold text-sw-forest">{g.label} <span className="text-base font-semibold text-sw-muted">({g.rows.length})</span></h2>
                <div className="grid gap-4 lg:grid-cols-2">
                  {g.rows.map((a) => {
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
                className={`relative min-w-0 overflow-hidden rounded-sheet border p-[18px] transition-[border-color,background-color,transform,box-shadow] duration-200 ease-out motion-safe:hover:-translate-y-0.5 hover:shadow-[0_16px_36px_-20px_rgb(11_61_42/0.35)] sm:p-5 ${riseClass} ${nextAppt && a.id === nextAppt.id ? 'border-sw-olive bg-sw-mint shadow-[inset_0_0_0_1px_var(--sw-olive)]' : isUpcoming ? 'border-sw-hairline bg-sw-card hover:border-sw-olive/50' : 'border-sw-hairline bg-sw-sage'}`}
              >
                {nextAppt && a.id === nextAppt.id ? (
                  <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-3 py-1 text-sm font-bold text-sw-forest">
                    ✦ {t('v6.doc.dash.nextPatient')} · {relTimeLabel(a.scheduledAt, t)}
                  </p>
                ) : ['SCHEDULED', 'CONFIRMED'].includes(a.status) && +new Date(a.scheduledAt) < Date.now() - 30 * 60000 ? (
                  <p className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-sm font-bold text-destructive">
                    {t('fix3.overdueAppt')} · {relTimeLabel(a.scheduledAt, t)}
                  </p>
                ) : null}
        <div className="flex items-start gap-3">
                  <span className="flex w-[68px] shrink-0 flex-col items-center rounded-card bg-sw-sage px-1 py-2.5 text-center">
                    <span className="text-lg font-bold leading-none tabular-nums text-sw-forest">
                      {fmtTime(dt).replace(/\s?[AP]M/i, '')}
                    </span>
                    <span className="mt-1 text-sm font-bold text-sw-muted">
                      {Number.isFinite(dt.getTime()) ? new Intl.DateTimeFormat(dateLocale(), { hour: 'numeric', hour12: true }).formatToParts(dt).find((p) => p.type === 'dayPeriod')?.value ?? '' : ''}
                    </span>
                    <span aria-hidden className="mt-2 flex size-9 items-center justify-center rounded-full bg-sw-mint text-sm font-bold text-sw-forest">
                      {initials(patientName) || 'P'}
                    </span>
                  </span>
          <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-semibold text-sw-forest">{patientName}</h2>
                    <p className="mt-0.5 line-clamp-1 text-base text-sw-muted">
                      {a.appointmentCode}
                    </p>
                  </div>
                </div>

                {a.reason ? (
                  <p className="mt-3 text-base leading-relaxed text-sw-muted">“{a.reason}”</p>
                ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Sticker className="px-3 py-1 text-sm font-bold">
                    <Icon aria-hidden />
                    {t(`appt.type.${a.type}`) || String(a.type ?? '').toLowerCase()}
                  </Sticker>
                  <StatusPill
                    status={a.status}
                    label={t(`appt.status.${a.status}`) || String(a.status ?? '').replace(/_/g, ' ')}
                  />
                </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-sw-hairline pt-4 text-base text-sw-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="size-5 text-sw-olive" aria-hidden />
                    {fmtDate(dt)}
                  </span>
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="size-5 text-sw-olive" aria-hidden />
                    {fmtTime(dt)}
                  </span>
                  <span className="font-semibold text-sw-forest">
                    <Currency amount={a.fee} />
                    <span className="font-normal text-sw-muted"> • {a.paymentStatus === 'PAID' ? t('prov2.doc.paymentPaid') : a.paymentStatus === 'FAILED' ? t('prov2.doc.paymentFailed') : a.paymentStatus === 'PENDING' ? t('prov2.doc.paymentPending') : a.paymentStatus}</span>
                  </span>
                </div>

                {isUpcoming && (
                  <Button
                    variant={nextAppt && a.id === nextAppt.id ? 'default' : 'outline'}
                    arrowChip={!!nextAppt && a.id === nextAppt.id}
                    size="sm"
                    className="mt-4 min-h-12 w-full justify-between text-base font-bold"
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
                        onClick={() => (!a.prescriptionId && !a.notes ? setCompleteTarget(a) : updateStatus(a, 'COMPLETED'))}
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
                  <p className="mt-4 flex items-center gap-2 rounded-card bg-sw-sage px-4 py-3 text-base text-sw-forest">
                    <CheckCircle2 className="size-5 shrink-0 text-sw-olive" aria-hidden />
                    {t('pro3.doc.appt.rxCreated', { prescriptions: t('doc.prescriptions') })}
                  </p>
                )}
              </article>
                  )
                  })}
                </div>
              </section>
            ))
          })()}
        </div>
      )}

      <AlertDialog open={!!completeTarget} onOpenChange={(o) => !o && setCompleteTarget(null)}>
        <AlertDialogContent className="ph-sec ph-dialog rounded-card border-sw-hairline bg-sw-card sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-bold text-sw-forest">{t('fix3.completeNeedsRx')}</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">{t('fix3.completeConfirmBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base">{t('common.cancel')}</AlertDialogCancel>
            <Button variant="outline" className="min-h-12 rounded-full px-5 text-base" onClick={() => { const a = completeTarget; setCompleteTarget(null); if (a) setView('doc-create-rx', { patientId: a.patient?.id || '' }) }}>
              {t('fix3.createRxFirst')}
            </Button>
            <AlertDialogAction className="min-h-12 rounded-full px-5 text-base" onClick={() => { const a = completeTarget; setCompleteTarget(null); if (a) updateStatus(a, 'COMPLETED') }}>
              {t('fix3.completeAnyway')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Cancel confirmation */}
      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => !o && !cancelling && setCancelTarget(null)}>
        <AlertDialogContent className="ph-sec ph-dialog rounded-card border-sw-hairline bg-sw-card sm:max-w-md">
          <AlertDialogHeader>
            <Eyebrow className="text-sm font-bold">{t('doc.allAppointments')}</Eyebrow>
            <AlertDialogTitle className="text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              {t('doc.cancel')}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-relaxed text-sw-muted">
              {t('pro3.doc.appt.cancelConfirm', {
                code: cancelTarget?.appointmentCode || '',
                name: cancelTarget?.patient?.user?.name || t('pro3.doc.appt.patientLower'),
              })}{' '}
              {t('fix3.cancelRefundNote')}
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
