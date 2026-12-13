'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Stethoscope, CalendarClock, Users, FileText, Wallet, RefreshCw, ChevronRight,
  ShieldCheck, Star, PlusCircle, ClipboardList, Clock, User, Pill, TrendingUp,
  AlertCircle,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge, Currency, Freshness,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { AiOpsPanel } from '@/components/app/common/ai-ops-panel'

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

function verificationBadge(status: string) {
  if (status === 'APPROVED') {
    return (
      <Badge variant="outline" className="bg-accent text-accent-foreground border-rekha font-medium">
        <ShieldCheck className="h-3 w-3 mr-1" />
        Verified
      </Badge>
    )
  }
  if (status === 'REJECTED') {
    return (
      <Badge variant="outline" className="bg-destructive/10 text-destructive border-destructive/30 font-medium">
        <AlertCircle className="h-3 w-3 mr-1" />
        Rejected
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="bg-secondary text-haldi-ink border-rekha font-medium">
      <Clock className="h-3 w-3 mr-1" />
      Pending verification
    </Badge>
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

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  const doctorName = session?.name || 'Doctor'
  const specialty = profile?.specialty || 'General Physician'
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

  const stats = [
    {
      label: t('doc.appointments'),
      value: todaysAppointments.length,
      icon: CalendarClock,
      color: 'text-info bg-accent',
      action: () => setView('doc-appointments'),
    },
    {
      label: t('doc.patients'),
      value: uniquePatients || prescriptions.length,
      icon: Users,
      color: 'text-primary bg-accent',
      action: () => setView('doc-patients'),
    },
    {
      label: t('doc.prescriptions'),
      value: prescriptions.length,
      icon: FileText,
      color: 'text-haldi-ink bg-secondary',
      action: () => setView('doc-prescriptions'),
    },
    {
      label: t('doc.earnings'),
      value: <Currency amount={earningsThisMonthPaise} />,
      icon: Wallet,
      color: 'text-primary bg-accent',
      action: () => setView('doc-appointments'),
    },
    {
      // No follow-up model exists yet; show real completed count instead
      // of inventing follow-ups (honest empty state in the card below).
      label: t('doc.followUps'),
      value: completedThisMonth,
      icon: ClipboardList,
      color: 'text-destructive bg-destructive/10',
      action: () => setView('doc-appointments'),
    },
  ]

  return (
    <div className="space-y-4 pb-4">
      {/* Welcome / header */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <Card className="flex-1 min-w-[260px] aangan-dots">
          <CardContent className="p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <div className="h-11 w-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <Stethoscope className="h-5 w-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-semibold truncate">{doctorName}</h1>
                  {verificationBadge(verificationStatus)}
                </div>
                <div className="text-sm text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Stethoscope className="h-3 w-3" />
                    {specialty}
                  </span>
                  {rating > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-haldi-ink">
                      <Star className="h-3 w-3 fill-haldi text-haldi-ink" />
                      {rating.toFixed(1)}
                    </span>
                  )}
                  {profile?.experienceYears ? (
                    <span className="inline-flex items-center gap-1">
                      <TrendingUp className="h-3 w-3" />
                      {profile.experienceYears} yr exp
                    </span>
                  ) : null}
                </div>
                {profile?.languages && (
                  <div className="text-[13px] text-muted-foreground mt-1">
                    Languages: {profile.languages}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
        <Button variant="outline" size="sm" onClick={load} aria-label={t('common.refresh')}>
          <RefreshCw className="h-4 w-4" />
          <span className="hidden sm:inline">{t('common.refresh')}</span>
        </Button>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {stats.map((s, i) => (
          <Card
            key={i}
            role="button"
            tabIndex={0}
            onClick={s.action}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && s.action()}
            className="pressable cursor-pointer hover:border-haldi hover:shadow-lift"
          >
            <CardContent className="p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground line-clamp-1">{s.label}</span>
                <span className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${s.color}`}>
                  <s.icon className="h-3.5 w-3.5" />
                </span>
              </div>
              <div className="text-xl font-semibold tabular-nums">{s.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Today's appointments (real API data) */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" />
                {t('doc.appointments')}
              </span>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setView('doc-appointments')}>
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
            <CardDescription className="text-xs">
              {todaysAppointments.length > 0
                ? `${todaysAppointments.length} scheduled for today.`
                : upcomingAppointments.length > 0
                  ? `None today. Next: ${new Date(upcomingAppointments[0].scheduledAt).toLocaleString()}.`
                  : 'No upcoming appointments.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(todaysAppointments.length > 0 ? todaysAppointments : upcomingAppointments.slice(0, 3)).length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="No appointments yet"
                message="Booked patient appointments will appear here."
                actionLabel={t('doc.allAppointments')}
                onAction={() => setView('doc-appointments')}
              />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {(todaysAppointments.length > 0 ? todaysAppointments : upcomingAppointments.slice(0, 3)).map((a) => (
                  <div
                    key={a.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setView('doc-appointments')}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('doc-appointments')}
                    className="pressable rounded-2xl border border-rekha bg-card p-4 hover:border-haldi hover:bg-accent/40 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          {a.patient?.user?.name || 'Patient'}
                        </div>
                        <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">{a.reason || a.status}</div>
                      </div>
                      <span className="shrink-0 rounded-md bg-accent text-info px-2 py-0.5 text-xs font-medium inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {new Date(a.scheduledAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Quick actions */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <PlusCircle className="h-4 w-4 text-primary" />
              Quick actions
            </CardTitle>
            <CardDescription className="text-xs">Common tasks for your clinic day.</CardDescription>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-2 gap-3">
            <Button
              size="sm"
              className="h-auto py-3 justify-start text-left"
              onClick={() => setView('doc-create-rx')}
              aria-label={t('doc.createRx')}
            >
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-primary-foreground/20 flex items-center justify-center shrink-0">
                  <PlusCircle className="h-4 w-4" />
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-medium">{t('doc.createRx')}</div>
                  <div className="text-[13px] opacity-80">Issue a new digital Rx</div>
                </div>
              </div>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-auto py-3 justify-start text-left"
              onClick={() => setView('doc-patients')}
              aria-label={t('doc.patients')}
            >
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                  <Users className="h-4 w-4 text-primary" />
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-medium">{t('doc.patients')}</div>
                  <div className="text-[13px] text-muted-foreground">View your patient list</div>
                </div>
              </div>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-auto py-3 justify-start text-left"
              onClick={() => setView('doc-prescriptions')}
              aria-label={t('doc.prescriptions')}
            >
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-secondary flex items-center justify-center shrink-0">
                  <FileText className="h-4 w-4 text-haldi-ink" />
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-medium">{t('doc.prescriptions')}</div>
                  <div className="text-[13px] text-muted-foreground">All prescriptions you&apos;ve issued</div>
                </div>
              </div>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-auto py-3 justify-start text-left"
              onClick={() => setView('doc-create-rx')}
              aria-label="Renew prescription"
            >
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-accent flex items-center justify-center shrink-0">
                  <ClipboardList className="h-4 w-4 text-info" />
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-medium">Renew Rx</div>
                  <div className="text-[13px] text-muted-foreground">Repeat a previous prescription</div>
                </div>
              </div>
            </Button>
          </CardContent>
        </Card>

        {/* Recent prescriptions */}
        <Card className="lg:col-span-1">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center justify-between">
              <span className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Recent prescriptions
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setView('doc-prescriptions')}
              >
                {t('common.viewAll')}
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {prescriptions.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No prescriptions yet"
                message="Issue your first digital prescription from the Quick actions above."
                actionLabel={t('doc.createRx')}
                onAction={() => setView('doc-create-rx')}
              />
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {prescriptions.slice(0, 6).map((p) => {
                  const itemsCount = (p.items || []).length
                  const firstMed = (p.items || [])[0]?.medicineName || 'Document-only'
                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setView('doc-prescriptions', { id: p.id })}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setView('doc-prescriptions', { id: p.id })}
                      className="rounded-2xl border border-rekha bg-card p-4 cursor-pointer hover:border-primary/40 hover:bg-accent/40 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm truncate flex items-center gap-1.5">
                            <Pill className="h-3.5 w-3.5 text-muted-foreground" />
                            {firstMed}
                          </div>
                          <div className="text-xs text-muted-foreground truncate">
                            {p.patient?.user?.name || 'Patient'} • {itemsCount} item{itemsCount !== 1 ? 's' : ''}
                          </div>
                        </div>
                        <StatusBadge status={p.status} label={t(`rx.status.${p.status}`) || p.status} />
                      </div>
                      <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : new Date(p.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Follow-ups: no follow-up model yet — honest empty state,
            never invented patients (final-audit). */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-primary" />
              {t('doc.followUps')}
            </CardTitle>
            <CardDescription className="text-xs">
              Follow-up tracking is not available yet. Completed consultations this month: {completedThisMonth}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={ClipboardList}
              title="No follow-ups tracked yet"
              message="When follow-up scheduling launches, due reviews will appear here. Until then, use appointments and prescriptions."
              actionLabel={t('doc.allAppointments')}
              onAction={() => setView('doc-appointments')}
            />
          </CardContent>
        </Card>
      </div>

      <AiOpsPanel variant="doctor" />

      {/* Footer freshness */}
      <p className="text-[13px] text-muted-foreground flex items-center gap-1 pt-1">
        <Freshness updatedAt={new Date().toISOString()} /> • Earnings = paid, completed consultations this month.
      </p>
    </div>
  )
}
