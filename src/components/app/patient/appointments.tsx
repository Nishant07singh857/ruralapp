'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Calendar, Clock, RefreshCw, ChevronRight, Video, Phone, MessageSquare, Stethoscope,
  Loader2, Video as VideoIcon, X, CalendarClock, CalendarPlus,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
  durationMin: number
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
  const setView = useAppStore((s) => s.setView)
  const [appointments, setAppointments] = React.useState<Appointment[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [filter, setFilter] = React.useState<'all' | 'upcoming' | 'past'>('all')
  const [detail, setDetail] = React.useState<Appointment | null>(null)
  const [open, setOpen] = React.useState(false)
  const [cancelReason, setCancelReason] = React.useState('')
  const [cancelling, setCancelling] = React.useState(false)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Appointment[] }>('/appointments')
      setAppointments(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const openDetail = (a: Appointment) => {
    setDetail(a)
    setCancelReason('')
    setOpen(true)
  }

  const handleCancel = async () => {
    if (!detail) return
    setCancelling(true)
    try {
      await api.post<{ appointment: Appointment }>(`/appointments/${detail.id}/cancel`, {
        reason: cancelReason.trim() || null,
      })
      toast.success(t('appt.cancelled'))
      setOpen(false)
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setCancelling(false)
    }
  }

  const filtered = appointments.filter((a) => {
    if (filter === 'upcoming') return UPCOMING_STATUSES.includes(a.status)
    if (filter === 'past') return PAST_STATUSES.includes(a.status)
    return true
  })

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Calendar className="h-5 w-5 text-primary" />
            {t('appt.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">{t('appt.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline">Refresh</span>
          </Button>
          <Button size="sm" onClick={() => setView('doctors')}>
            <CalendarPlus className="h-4 w-4" />
            {t('appt.book')}
          </Button>
        </div>
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList>
          <TabsTrigger value="all">{t('appt.all')}</TabsTrigger>
          <TabsTrigger value="upcoming">{t('appt.upcoming')}</TabsTrigger>
          <TabsTrigger value="past">{t('appt.past')}</TabsTrigger>
        </TabsList>
      </Tabs>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title={t('appt.empty')}
          message="Book a consultation with any verified doctor to get started."
          actionLabel={t('appt.book')}
          onAction={() => setView('doctors')}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => {
            const Icon = typeIcon(a.type)
            const dt = new Date(a.scheduledAt)
            const isPast = PAST_STATUSES.includes(a.status)
            return (
              <Card
                key={a.id}
                role="button"
                tabIndex={0}
                onClick={() => openDetail(a)}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(a)}
                className={`cursor-pointer hover:border-primary/40 hover:shadow-sm transition ${isPast ? 'opacity-90' : ''}`}
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <Stethoscope className="h-4 w-4 text-primary shrink-0" />
                        {a.doctor?.user?.name || 'Doctor'}
                        <span className="text-xs font-normal text-muted-foreground truncate">
                          • {a.doctor?.specialty || ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{a.appointmentCode}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] capitalize">
                        <Icon className="h-3 w-3 mr-0.5" />
                        {t(`appt.type.${a.type}`) || a.type.toLowerCase()}
                      </Badge>
                      <StatusBadge
                        status={a.status}
                        label={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')}
                      />
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  {a.reason && (
                    <div className="text-xs text-muted-foreground line-clamp-2">{a.reason}</div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <CalendarClock className="h-3 w-3" />
                      {dt.toLocaleDateString()} {dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" /> {a.durationMin} min
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Currency amount={a.fee} />
                    </span>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              {t('appt.viewDetails')}
            </DialogTitle>
            <DialogDescription>
              {detail?.appointmentCode}
            </DialogDescription>
          </DialogHeader>

          {detail && (
            <div className="space-y-3">
              <div className="rounded-lg border border-border/60 p-3 space-y-1.5">
                <div className="font-medium flex items-center gap-1.5">
                  <Stethoscope className="h-4 w-4 text-primary" />
                  {detail.doctor?.user?.name || 'Doctor'}
                </div>
                <div className="text-xs text-muted-foreground">{detail.doctor?.specialty}</div>
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  <CalendarClock className="h-3 w-3" />
                  {new Date(detail.scheduledAt).toLocaleString()}
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {detail.durationMin} minutes • <Currency amount={detail.fee} />
                </div>
                <div className="text-xs flex items-center gap-1">
                  <span className="text-muted-foreground">{t('appt.type')}:</span>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {t(`appt.type.${detail.type}`) || detail.type.toLowerCase()}
                  </Badge>
                </div>
                <div className="text-xs flex items-center gap-1.5">
                  <span className="text-muted-foreground">{t('appt.status')}:</span>
                  <StatusBadge
                    status={detail.status}
                    label={t(`appt.status.${detail.status}`) || detail.status.replace(/_/g, ' ')}
                  />
                </div>
                {detail.reason && (
                  <div className="text-xs">
                    <span className="text-muted-foreground">{t('appt.reason')}:</span>{' '}
                    <span className="text-foreground">{detail.reason}</span>
                  </div>
                )}
                {detail.notes && (
                  <div className="text-xs">
                    <span className="text-muted-foreground">Notes:</span>{' '}
                    <span className="text-foreground">{detail.notes}</span>
                  </div>
                )}
              </div>

              {detail.meetingLink && detail.type === 'VIDEO' && UPCOMING_STATUSES.includes(detail.status) && (
                <Button asChild className="w-full">
                  <a href={detail.meetingLink} target="_blank" rel="noopener noreferrer">
                    <VideoIcon className="h-4 w-4" />
                    {t('appt.joinCall')}
                  </a>
                </Button>
              )}

              {UPCOMING_STATUSES.includes(detail.status) && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="cancel-reason">{t('appt.cancelReason')}</Label>
                    <Textarea
                      id="cancel-reason"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      rows={2}
                      placeholder="Optional"
                    />
                  </div>
                  <Button
                    variant="outline"
                    className="w-full text-rose-700 border-rose-200 hover:bg-rose-50"
                    onClick={handleCancel}
                    disabled={cancelling}
                  >
                    {cancelling ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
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
    </div>
  )
}
