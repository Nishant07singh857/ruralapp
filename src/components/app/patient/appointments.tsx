'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { fmtTime } from '@/components/app/common/format-date'
import { useAppointments, useCancelAppointment } from '@/lib/query/hooks'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Clock,
  RefreshCw,
  Video,
  Phone,
  MessageSquare,
  Loader2,
  Video as VideoIcon,
  X,
  CalendarClock,
  ArrowUpRight,
} from 'lucide-react'
import { StatusBadge, Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, AvatarDisc, FocalBand, FocalStat, Segmented, fmtDate, fmtDateTime, statusLabel, useInFlightGuard, ListSearch, SortSelect, tOr, ShowMore, useVisibleCount } from './kit'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { friendlyError } from '@/lib/friendly-error'

interface Doctor {
  id: string
  specialty: string
  consultationFee: number
  user: { name: string; avatarUrl: string | null }
}

interface Appointment {
  id: string
  appointmentCode: string
  scheduledAt: string
  durationMin?: number
  type: string
  status: string
  reason: string | null
  notes: string | null
  fee: number
  paymentStatus: string
  meetingLink: string | null
  doctor?: { id: string; specialty: string; user: { name: string } }
  patient?: { id: string; user: { name: string } }
}

const UPCOMING_STATUSES = ['SCHEDULED', 'CONFIRMED', 'IN_PROGRESS']
const PAST_STATUSES = ['COMPLETED', 'CANCELLED', 'NO_SHOW']

function typeIcon(type: string) {
  if (type === 'AUDIO') return Phone
  if (type === 'CHAT') return MessageSquare
  return Video
}

export function AppointmentsView() {
  const t = useT()
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const appointmentsQuery = useAppointments<{ items: Appointment[] }>()
  const cancelAppointment = useCancelAppointment<{ appointment: Appointment }>()
  const appointments = appointmentsQuery.data?.items || []
  const loading = appointmentsQuery.isLoading
  const error = appointmentsQuery.error ? friendlyError(appointmentsQuery.error) : null
  const [filter, setFilter] = React.useState<'all' | 'upcoming' | 'past'>('all')
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState('soonest')
  const visible = useVisibleCount(12, `${search}|${filter}|${sort}`)
  const [detail, setDetail] = React.useState<Appointment | null>(null)
  const [open, setOpen] = React.useState(false)
  const [cancelReason, setCancelReason] = React.useState('')
  const [cancelling, setCancelling] = React.useState(false)
  const { confirm, confirmDialog } = useConfirm()

  const { refetch } = appointmentsQuery
  const load = React.useCallback(() => { refetch() }, [refetch])


  const openDetail = (a: Appointment) => {
    setDetail(a)
    setCancelReason('')
    setOpen(true)
  }

  const handleCancel = async () => {
    if (!detail) return
    if (!guard.tryStart('setCancelling')) return
    setCancelling(true)
    try {
      await cancelAppointment.mutateAsync({
        id: detail.id,
        reason: cancelReason.trim() || null,
      })
      toast.success(t('appt.cancelled'))
      setOpen(false)
      load()
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setCancelling'); setCancelling(false)
    }
  }

  const filtered = appointments
    .filter((a) => {
      if (filter === 'upcoming' && !UPCOMING_STATUSES.includes(a.status)) return false
      if (filter === 'past' && !PAST_STATUSES.includes(a.status)) return false
      const q = search.trim().toLowerCase()
      return !q || `${a.appointmentCode || ''} ${a.doctor?.user?.name || ''} ${a.doctor?.specialty || ''} ${a.type || ''}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'latest'
      ? String(b.scheduledAt || '').localeCompare(String(a.scheduledAt || ''))
      : String(a.scheduledAt || '').localeCompare(String(b.scheduledAt || '')))

  return (
    <div className="space-y-6 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Eyebrow>{t('pat2.appt.eyebrow')}</Eyebrow>
          <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
            {t('appt.title')}
          </h1>
          <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">
            {t('appt.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
            <RefreshCw className="size-5" aria-hidden />
            <span className="hidden sm:inline">{t('common.refresh')}</span>
          </Button>
          <ArrowButton size="sm" onClick={() => setView('doctors')}>
            {t('appt.book')}
          </ArrowButton>
        </div>
      </header>

      {appointments.some((a) => UPCOMING_STATUSES.includes(a.status)) ? (
        <FocalBand eyebrow={t('appt.upcoming')} delay={60}>
          <div className="mt-1 grid grid-cols-2 gap-3 sm:max-w-lg">
            <FocalStat label={t('appt.upcoming')} value={appointments.filter((a) => UPCOMING_STATUSES.includes(a.status)).length} />
            <FocalStat label={t('appt.all')} value={appointments.length} />
          </div>
        </FocalBand>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <ListSearch value={search} onChange={setSearch}
          placeholder={tOr(t, 'pat2.appt.search', 'Search doctor or appointment code')}
          label={tOr(t, 'pat2.appt.search', 'Search doctor or appointment code')} />
        <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
          options={[
            { value: 'soonest', label: tOr(t, 'pat2.appt.sortSoonest', 'Soonest first') },
            { value: 'latest', label: tOr(t, 'pat2.appt.sortLatest', 'Latest first') },
          ]} />
      </div>
      <Segmented
        options={[
          { value: 'all', label: t('appt.all'), badge: appointments.length || undefined },
          { value: 'upcoming', label: t('appt.upcoming'), badge: appointments.filter((a) => UPCOMING_STATUSES.includes(a.status)).length || undefined },
          { value: 'past', label: t('appt.past'), badge: appointments.filter((a) => PAST_STATUSES.includes(a.status)).length || undefined },
        ]}
        value={filter}
        onChange={(v) => setFilter(v as typeof filter)}
      />

      {loading ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={
            <ArrowButton onClick={load}>
              {t('common.retry')}
            </ArrowButton>
          }
        />
      ) : filtered.length === 0 ? (
        appointments.length > 0 ? (
          <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
            action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => { setSearch(''); setFilter('all') }}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
        ) : (
          <EmptyArt kind="calendar"
            title={t('appt.empty')}
            sub={t('pat2.appt.emptyBody')}
            action={
              <ArrowButton onClick={() => setView('doctors')}>
                {t('appt.book')}
              </ArrowButton>
            }
          />
        )
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.slice(0, visible.count).map((a) => {
            const Icon = typeIcon(a.type)
            const dt = new Date(a.scheduledAt)
            const isPast = PAST_STATUSES.includes(a.status)
            return (
              <article
                key={a.id}
                className={`p-card p-rise relative p-5 transition-[color,background-color,border-color,transform] hover:border-sw-olive/60 sm:p-6 ${
                  isPast ? 'bg-sw-sage/60' : 'bg-sw-card'
                } motion-safe:active:scale-[0.99]`}
              >
                <div className="flex items-start justify-between gap-3">
                  <AvatarDisc name={a.doctor?.user?.name} size="size-14" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg leading-snug font-semibold text-sw-forest">
                      <button type="button" onClick={() => openDetail(a)} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">
                      {a.doctor?.user?.name || t('pat2.appt.doctorFallback')}
                      {a.doctor?.specialty ? (
                        <span className="font-medium text-sw-muted">
                          {' · '}
                          {a.doctor.specialty}
                        </span>
                      ) : null}
                      </button>
                    </h2>
                    <p className="mt-0.5 text-sm text-sw-muted">{a.appointmentCode}</p>
                  </div>
                  <span
                    aria-hidden
                    className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest"
                  >
                    <ArrowUpRight className="size-5 rtl:-scale-x-100" />
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge variant="sticker">
                    <Icon aria-hidden />
                    {t(`appt.type.${a.type}`) || a.type.toLowerCase()}
                  </Badge>
                  <StatusBadge
                    status={a.status}
                    label={statusLabel(t, 'appt.status', a.status)}
                  />
                </div>

                {a.reason && (
                  <p className="mt-3 line-clamp-2 text-base leading-relaxed text-sw-muted">
                    {a.reason}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-sw-hairline pt-4 text-base text-sw-muted">
                  <span className="inline-flex items-center gap-1.5 font-medium text-sw-forest">
                    <CalendarClock className="size-5 text-sw-olive" aria-hidden />
                    {fmtDate(dt)}{' '}
                    {fmtTime(dt)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="size-5 text-sw-olive" aria-hidden />
                    {t('pat2.appt.minutes', { minutes: a.durationMin && a.durationMin > 0 ? a.durationMin : 30 })}
                  </span>
                  <span className="ms-auto text-lg font-semibold tabular-nums text-sw-forest">
                    <Currency amount={a.fee} />
                  </span>
                </div>
              </article>
            )
          })}
        </div>
      )}
      {!loading && !error ? (
        <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
          onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
          countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />
      ) : null}

      {/* Detail dialog */}
      <Dialog open={open} onOpenChange={(o) => { if (!cancelling) setOpen(o) }}>
        <DialogContent showCloseButton={false} className="rounded-card border-sw-hairline bg-sw-card sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <LocalizedDialogClose />
          <DialogHeader className="text-start">
            <Eyebrow>{t('pat2.appt.eyebrow')}</Eyebrow>
            <DialogTitle className="text-2xl font-medium tracking-tight text-sw-forest pe-12">
              {t('appt.viewDetails')}
            </DialogTitle>
            <DialogDescription className="text-base text-sw-muted">
              {detail?.appointmentCode}
            </DialogDescription>
          </DialogHeader>

          {detail && (
            <div className="space-y-4">
              <div className="space-y-3 rounded-card bg-sw-sage p-5 text-base">
                <div>
                  <p className="text-lg font-semibold text-sw-forest">
                    {detail.doctor?.user?.name || t('pat2.appt.doctorFallback')}
                  </p>
                  {detail.doctor?.specialty && (
                    <p className="text-sw-muted">{detail.doctor.specialty}</p>
                  )}
                </div>
                <dl className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-sw-muted">
                      <CalendarClock className="size-5 text-sw-olive" aria-hidden />
                      {t('appt.scheduledAt')}
                    </dt>
                    <dd className="font-medium text-sw-forest">
                      {fmtDateTime(detail.scheduledAt)}
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="inline-flex items-center gap-1.5 text-sw-muted">
                      <Clock className="size-5 text-sw-olive" aria-hidden />
                      {t('pat2.appt.minutes', { minutes: detail.durationMin && detail.durationMin > 0 ? detail.durationMin : 30 })}
                    </dt>
                    <dd className="text-lg font-semibold tabular-nums text-sw-forest">
                      <Currency amount={detail.fee} />
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="text-sw-muted">{t('appt.type')}</dt>
                    <dd>
                      <Badge variant="sticker">
                        {t(`appt.type.${detail.type}`) || detail.type.toLowerCase()}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="text-sw-muted">{t('pat.status')}</dt>
                    <dd>
                      <StatusBadge
                        status={detail.status}
                        label={statusLabel(t, 'appt.status', detail.status)}
                      />
                    </dd>
                  </div>
                  {detail.reason && (
                    <div>
                      <dt className="text-sw-muted">{t('appt.reason')}</dt>
                      <dd className="mt-0.5 leading-relaxed text-sw-ink">{detail.reason}</dd>
                    </div>
                  )}
                  {detail.notes && (
                    <div>
                      <dt className="text-sw-muted">{t('pat2.appt.notes')}</dt>
                      <dd className="mt-0.5 leading-relaxed text-sw-ink">{detail.notes}</dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Zero-learning: one big button into the consult room
                  (consent + video + chat), no raw meeting links. */}
              {UPCOMING_STATUSES.includes(detail.status) && (
                <ArrowButton
                  variant="lime"
                  className="w-full justify-between text-lg"
                  onClick={() => setView('consult-room', { id: detail.id })}
                >
                  <span className="inline-flex items-center gap-2">
                    <VideoIcon className="size-6" aria-hidden />
                    {t('pat2.appt.talkToDoctor')}
                  </span>
                </ArrowButton>
              )}

              {UPCOMING_STATUSES.includes(detail.status) && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="cancel-reason" className="text-base font-semibold text-sw-forest">
                      {t('appt.cancelReason')}
                    </Label>
                    <Textarea
                      id="cancel-reason"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      rows={2}
                      placeholder={t('common.optional')}
                      className="rounded-card border-input bg-sw-card px-5"
                    />
                  </div>
                  <Button
                    variant="outline"
                    className="w-full border-destructive/40 text-destructive hover:bg-destructive/10"
                    onClick={async () => {
                      if (!await confirm(t('pat.cancelApptConfirm'), { destructive: true })) return
                      handleCancel()
                    }}
                    disabled={cancelling}
                  >
                    {cancelling ? (
                      <Loader2 className="size-5 animate-spin" aria-hidden />
                    ) : (
                      <X className="size-5" aria-hidden />
                    )}
                    {t('appt.cancel')}
                  </Button>
                </>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={cancelling}>
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
