'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft, Calendar, Clock, Loader2, Stethoscope, Star, ShieldCheck, Video, Phone, MessageSquare,
  CheckCircle2,
} from 'lucide-react'
import {
  LoadingState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

interface Doctor {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  rating: number
  verificationStatus: string
  user: { name: string }
}

interface SlotDay {
  date: string
  dayLabel: string
  slots: { time: string; available: boolean; iso: string }[]
}

const TYPES = [
  { key: 'VIDEO', label: 'appt.type.VIDEO', icon: Video },
  { key: 'AUDIO', label: 'appt.type.AUDIO', icon: Phone },
  { key: 'CHAT', label: 'appt.type.CHAT', icon: MessageSquare },
]

export function BookAppointmentView() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const doctorId = viewParams.doctorId

  const [doctor, setDoctor] = React.useState<Doctor | null>(null)
  const [slots, setSlots] = React.useState<SlotDay[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedIso, setSelectedIso] = React.useState<string>('')
  const [type, setType] = React.useState('VIDEO')
  const [reason, setReason] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  // Need to find the doctor. The /doctors endpoint returns all approved doctors.
  const load = React.useCallback(async () => {
    if (!doctorId) {
      setError('No doctor selected')
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const docs = await api.get<{ items: Doctor[] }>('/doctors')
      const found = (docs.items || []).find((d) => d.id === doctorId) || null
      if (!found) {
        setError('Doctor not found or not approved')
      } else {
        setDoctor(found)
      }
      // Fetch slots
      const slotsRes = await api.get<{ days: SlotDay[] }>(`/doctors/${doctorId}/slots`)
      setSlots(slotsRes.days || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [doctorId])

  React.useEffect(() => { load() }, [load])

  const handleSubmit = async () => {
    if (!doctor) return
    if (!selectedIso) {
      toast.error('Please pick a time slot')
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post<{ appointment: any }>('/appointments', {
        doctorId: doctor.id,
        scheduledAt: selectedIso,
        type,
        reason: reason.trim() || null,
      })
      toast.success(t('appt.booked'), {
        description: `${doctor.user.name} • ${new Date(selectedIso).toLocaleString()} • ${res.appointment?.appointmentCode || ''}`,
      })
      setView('appointments', { id: res.appointment?.id })
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={() => setView('doctors')} />

  return (
    <div className="space-y-4 pb-4 max-w-3xl mx-auto">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setView('doctors')}
          aria-label={t('common.back')}
        >
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <Calendar className="h-5 w-5 text-primary" />
          {t('appt.book')}
        </h1>
      </div>

      {doctor && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 text-base font-semibold">
                {doctor.user.name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate flex items-center gap-1.5">
                  {doctor.user.name}
                  {doctor.verificationStatus === 'APPROVED' && (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                </div>
                <div className="text-xs text-muted-foreground">{doctor.specialty}</div>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="inline-flex items-center gap-0.5 text-[11px] text-amber-600">
                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                    <span className="font-medium">{doctor.rating.toFixed(1)}</span>
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {doctor.experienceYears} yr exp
                  </span>
                  {doctor.languages && (
                    <span className="text-[11px] text-muted-foreground">{doctor.languages}</span>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-muted-foreground">{t('appt.fee')}</div>
                <div className="font-semibold"><Currency amount={doctor.consultationFee} /></div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-primary" />
            {t('appt.pickDate')}
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {slots.map((day) => (
              <div
                key={day.date}
                className={`rounded-lg border p-2.5 transition ${
                  selectedIso && day.slots.some((s) => s.iso === selectedIso)
                    ? 'border-primary bg-primary/5'
                    : 'border-border/60'
                }`}
              >
                <div className="text-xs font-medium mb-2">{day.dayLabel}</div>
                <div className="grid grid-cols-4 gap-1">
                  {day.slots.map((s) => {
                    const selected = selectedIso === s.iso
                    return (
                      <button
                        key={s.iso}
                        type="button"
                        disabled={!s.available}
                        onClick={() => setSelectedIso(s.iso)}
                        aria-label={`${day.dayLabel} ${s.time}`}
                        className={`text-[11px] px-1.5 py-1.5 rounded-md transition ${
                          selected
                            ? 'bg-primary text-primary-foreground font-medium'
                            : s.available
                              ? 'bg-muted/60 hover:bg-primary/10 hover:text-primary text-foreground'
                              : 'bg-muted/30 text-muted-foreground/50 line-through cursor-not-allowed'
                        }`}
                      >
                        {s.time}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Stethoscope className="h-4 w-4 text-primary" />
            {t('appt.consultationType')}
          </h2>
          <div className="grid grid-cols-3 gap-2">
            {TYPES.map((typ) => {
              const Icon = typ.icon
              const selected = type === typ.key
              return (
                <button
                  key={typ.key}
                  type="button"
                  onClick={() => setType(typ.key)}
                  className={`flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-xs transition ${
                    selected
                      ? 'border-primary bg-primary/10 text-primary font-medium'
                      : 'border-border/60 hover:bg-accent/40'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {t(typ.label)}
                </button>
              )
            })}
          </div>

          <Separator />

          <div className="space-y-1.5">
            <Label htmlFor="appt-reason">{t('appt.reasonLabel')}</Label>
            <Textarea
              id="appt-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Briefly describe symptoms or reason"
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {selectedIso ? (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {new Date(selectedIso).toLocaleString()}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {t('appt.pickDate')}
            </span>
          )}
        </div>
        <Button onClick={handleSubmit} disabled={submitting || !selectedIso} className="min-w-32">
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calendar className="h-4 w-4" />}
          {t('appt.confirmBooking')}
        </Button>
      </div>
    </div>
  )
}
