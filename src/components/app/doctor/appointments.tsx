'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { useDoctorAppointments } from '@/lib/query/hooks'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Calendar, Clock, RefreshCw, Video, Phone, MessageSquare, Stethoscope,
  Loader2, X, CheckCircle2, PlayCircle, FileText,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { useUiMode, ProToolbar, ProBarChart } from '@/components/app/common/pro-mode'
import { applyProFilter, countBy, statusOptions, type ProSort } from '@/lib/ui-mode'
import { WorkVerdict } from '@/components/app/common/work-verdict'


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
      toast.success(`Appointment ${status.toLowerCase().replace(/_/g, ' ')}`)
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
  const nextAppt = appointments.filter((a) => UPCOMING.includes(a.status))
    .sort((a, b) => +new Date(a.scheduledAt) - +new Date(b.scheduledAt))[0]

  return (
    <div className={isPro ? 'pro-dense space-y-3 pb-4' : 'space-y-4 pb-4'}>
<WorkVerdict
        eyebrow={t('doc.allAppointments')}
        value={appointments.filter((a) => UPCOMING.includes(a.status)).length}
        sentence="मरीज़ लाइन में हैं"
        sub={nextAppt ? `अगला — ${nextAppt.patient?.user.name ?? 'मरीज़'} · ${new Date(nextAppt.scheduledAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'अभी कोई आने वाला consult नहीं'}
        hisaab={`आज का हिसाब — पूरे हुए ${appointments.filter((a) => a.status === 'COMPLETED').length} consult · कुल ${appointments.length}`}
        action={<Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}><RefreshCw className="h-4 w-4" /><span className="hidden sm:inline">{t('common.refresh')}</span></Button>}
      />

      <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
        <TabsList>
          <TabsTrigger value="upcoming">{t('appt.upcoming')}</TabsTrigger>
          <TabsTrigger value="past">{t('appt.past')}</TabsTrigger>
          <TabsTrigger value="all">{t('appt.all')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {isPro && <ProToolbar query={proQuery} onQuery={setProQuery} status={proStatus} onStatus={setProStatus}
        statuses={statusOptions(appointments, (a) => a.status)} sort={proSort} onSort={setProSort}
        count={filtered.length} total={appointments.length} placeholder="Search patient / code / reason…  ( / )" />}
      {isPro && <ProBarChart title="Appointments by status" data={countBy(appointments, (a) => a.status)} />}

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Calendar}
          title={t('appt.empty')}
          message="Patient bookings will appear here automatically."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((a) => {
            const Icon = typeIcon(a.type)
            const dt = new Date(a.scheduledAt)
            const isUpcoming = UPCOMING.includes(a.status)
            const canConfirm = a.status === 'SCHEDULED'
            const canStart = a.status === 'CONFIRMED'
            const canComplete = a.status === 'IN_PROGRESS'
            const canCancel = UPCOMING.includes(a.status)
            const canCreateRx = a.status === 'COMPLETED' && !a.prescriptionId
            return (
              <Card key={a.id}>
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold truncate flex items-center gap-1.5">
                        <Stethoscope className="h-4 w-4 text-primary shrink-0" />
                        {a.patient?.user?.name || 'Patient'}
                      </div>
                      <div className="text-[13px] text-muted-foreground truncate">
                        {a.appointmentCode} • {a.reason || 'No reason provided'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[13px] capitalize">
                        <Icon className="h-3 w-3 mr-0.5" />
                        {t(`appt.type.${a.type}`) || a.type.toLowerCase()}
                      </Badge>
                      <StatusBadge
                        status={a.status}
                        label={t(`appt.status.${a.status}`) || a.status.replace(/_/g, ' ')}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-0.5">
                      <Calendar className="h-3 w-3" />
                      {dt.toLocaleDateString()}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" />
                      {dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Currency amount={a.fee} /> • {a.paymentStatus}
                    </span>
                  </div>

                  {a.status !== 'CANCELLED' && (
                    <Button className="min-h-12 w-full text-base" onClick={() => setView('doc-consult-room', { id: a.id })}>
                      <Video className="h-5 w-5" />
                      Consult room kholein / Open consult room
                    </Button>
                  )}

                  {(canConfirm || canStart || canComplete || canCancel || canCreateRx) && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-border/40">
                      {canConfirm && (
                        <Button
                          size="sm"
                          onClick={() => updateStatus(a, 'CONFIRMED')}
                          disabled={actioning === a.id}
                          className="bg-secondary hover:bg-secondary"
                        >
                          {actioning === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          {t('doc.confirm')}
                        </Button>
                      )}
                      {canStart && (
                        <Button
                          size="sm"
                          onClick={() => updateStatus(a, 'IN_PROGRESS')}
                          disabled={actioning === a.id}
                        >
                          {actioning === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlayCircle className="h-3.5 w-3.5" />}
                          {t('doc.startConsultation')}
                        </Button>
                      )}
                      {canComplete && (
                        <Button
                          size="sm"
                          onClick={() => updateStatus(a, 'COMPLETED')}
                          disabled={actioning === a.id}
                          className="bg-secondary hover:bg-secondary"
                        >
                          {actioning === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                          {t('doc.completeConsultation')}
                        </Button>
                      )}
                      {canCreateRx && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setView('doc-create-rx', { patientId: a.patient?.id || '' })}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          {t('doc.createRxForAppt')}
                        </Button>
                      )}
                      {canCancel && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-destructive border-destructive/40 hover:bg-destructive/10 ml-auto"
                          onClick={() => setCancelTarget(a)}
                          disabled={actioning === a.id}
                        >
                          <X className="h-3.5 w-3.5" />
                          {t('doc.cancel')}
                        </Button>
                      )}
                    </div>
                  )}

                  {a.prescriptionId && a.status === 'COMPLETED' && (
                    <div className="text-xs text-success bg-secondary border border-border rounded-md px-2 py-1.5 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Prescription created. View in {t('doc.prescriptions')}.
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* Cancel confirmation */}
      <AlertDialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('doc.cancel')}</AlertDialogTitle>
            <AlertDialogDescription>
              Cancel appointment {cancelTarget?.appointmentCode || ''} with{' '}
              {cancelTarget?.patient?.user?.name || 'patient'}? The patient will be notified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelling}>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleCancel()
              }}
              disabled={cancelling}
              className="bg-destructive hover:bg-destructive/10"
            >
              {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {t('doc.cancel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
