'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  ArrowLeft,
  Calendar,
  Clock,
  Loader2,
  Star,
  ShieldCheck,
  Video,
  Phone,
  MessageSquare,
  CheckCircle2,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { Sticker } from '@/components/design/sticker'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { EmptyArt, AvatarDisc, fmtDateTime, fmtRating, safeNumber, tOr, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { bcp47ForLang } from '@/lib/i18n/registry'
import { BackButton } from '@/components/design/back-button'

interface Doctor {
  id: string
  specialty: string
  qualification: string | null
  registrationNumber: string | null
  experienceYears: number
  consultationFee: number
  languages: string | null
  rating: number
  ratingCount?: number | null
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

function StepHeading({ step, total, title }: { step: number; total: number; title: string }) {
  const t = useT()
  // Key pending in i18n packs (reported): English fallback, never raw key.
  const key = 'pat2.book.stepOf'
  const translated = t(key, { step, total })
  const stepLabel = translated === key ? `Step ${step}/${total}` : translated
  return (
    <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xl font-semibold tracking-tight text-sw-forest">
      <span className="rounded-full bg-sw-sage px-3 py-1 text-sm font-bold tracking-wide text-sw-forest">
        {stepLabel}
      </span>
      {title}
    </h2>
  )
}

export function BookAppointmentView() {
  const t = useT()
  const guard = useInFlightGuard()
  const lang = useAppStore((s) => s.lang) as string
  // Day label + slot time in the patient's language, 12-hour clock
  // (server dayLabel/time are en-IN 24h — "17:30" meant little to a
  // Hindi-first patient). IST wall clock via the slot instant.
  const locale = bcp47ForLang(lang)
  const dayLabel = (date: string, fallback: string) => {
    const d = new Date(`${date}T00:00:00Z`)
    return Number.isNaN(d.getTime())
      ? fallback
      : d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  }
  const slotTime = (iso: string, fallback: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime())
      ? fallback
      : d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
  }
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const doctorId = viewParams.doctorId

  const [doctor, setDoctor] = React.useState<Doctor | null>(null)
  const [slots, setSlots] = React.useState<SlotDay[]>([])
  // Honest availability (P2): 'NOT_PUBLISHED' = clinic never published
  // timings, so there are no real slots to show — never invent a grid.
  const [availability, setAvailability] = React.useState<'PUBLISHED' | 'NOT_PUBLISHED'>('PUBLISHED')
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [selectedIso, setSelectedIso] = React.useState<string>('')
  const [type, setType] = React.useState('VIDEO')
  const [reason, setReason] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)

  // Need to find the doctor. The /doctors endpoint returns all approved doctors.
  const load = React.useCallback(async () => {
    if (!doctorId) {
      setError(t('pat.noDoctorSelected'))
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [docs, slotsRes] = await Promise.allSettled([
        api.get<{ items: Doctor[] }>('/doctors'),
        api.get<{ days: SlotDay[]; availability?: string }>(`/doctors/${doctorId}/slots`),
      ])
      if (docs.status === 'rejected' && slotsRes.status === 'rejected') throw docs.reason
      if (docs.status === 'fulfilled') {
        const found = (Array.isArray(docs.value.items) ? docs.value.items : []).find((d) => d.id === doctorId) || null
        if (!found) setError(t('pat.doctorNotFound'))
        else setDoctor(found)
      }
      if (slotsRes.status === 'fulfilled') {
        setSlots(Array.isArray(slotsRes.value.days) ? slotsRes.value.days : [])
        setAvailability(slotsRes.value.availability === 'NOT_PUBLISHED' ? 'NOT_PUBLISHED' : 'PUBLISHED')
      }
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [doctorId])

  React.useEffect(() => { load() }, [load])

  const handleSubmit = async () => {
    if (!doctor) return
    if (!selectedIso) {
      toast.error(t('pat.pickTimeSlot'))
      return
    }
    if (new Date(selectedIso).getTime() <= Date.now()) {
      toast.error(tOr(t, 'pat2.book.slotPast', 'That time has passed — pick another slot'))
      setSelectedIso('')
      return
    }
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      const res = await api.post<{ appointment: any }>('/appointments', {
        doctorId: doctor.id,
        scheduledAt: selectedIso,
        type,
        reason: reason.trim() || null,
      })
      toast.success(t('appt.booked'), {
        description: `${doctor.user?.name || ''} • ${fmtDateTime(selectedIso)} • ${res.appointment?.appointmentCode || ''}`,
      })
      setView('appointments', { id: res.appointment?.id })
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  const anySlotAvailable = slots.some((day) => (day.slots || []).some((s) => s.available))
  const allSlotsFull = slots.length > 0 && !anySlotAvailable

  if (loading && !doctor) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={doctorId ? t('common.error') : error}
        description={doctorId ? error : undefined}
        action={
          <span className="flex flex-wrap gap-2">
            {doctorId ? <ArrowButton onClick={load}>{t('common.retry')}</ArrowButton> : null}
            <ArrowButton onClick={() => setView('doctors')}>
              {t('pat2.book.backToDoctors')}
            </ArrowButton>
          </span>
        }
      />
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <header className="flex items-center gap-3">
        <BackButton onClick={() => setView('doctors')}>{t('common.back')}</BackButton>
        <div>
          <Eyebrow>{t('pat2.book.eyebrow')}</Eyebrow>
          <h1 className="mt-1 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
            {t('appt.book')}
          </h1>
        </div>
      </header>

      {doctor && (
        <section className="p-focal-mint p-rise p-5 sm:p-6">
          <div className="flex flex-wrap items-start gap-4">
            <AvatarDisc name={doctor.user?.name || ''} size="size-16" className="text-xl" />
            <div className="min-w-0 flex-1">
              <h2 className="text-xl leading-snug font-semibold text-sw-forest">
                {doctor.user?.name || ''}
              </h2>
              <p className="mt-0.5 text-base text-sw-muted">{doctor.specialty}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {doctor.verificationStatus === 'APPROVED' && (
                  <Sticker>
                    <ShieldCheck aria-hidden />
                    {t('pat.verified')}
                  </Sticker>
                )}
                {safeNumber(doctor.rating) > 0 && safeNumber(doctor.ratingCount) > 0 && (
                  <Sticker>
                    <Star className="fill-sw-olive text-sw-olive" aria-hidden />
                    <span className="tabular-nums">{fmtRating(doctor.rating)} ({safeNumber(doctor.ratingCount)})</span>
                  </Sticker>
                )}
                {safeNumber(doctor.experienceYears) > 0 && (
                  <Sticker tone="sage">
                    {t('pat2.doctors.experience', { years: safeNumber(doctor.experienceYears) })}
                  </Sticker>
                )}
                {doctor.languages && <Sticker tone="sage">{doctor.languages}</Sticker>}
              </div>
            </div>
            <div className="text-end">
              <p className="text-sm text-sw-muted">{t('appt.fee')}</p>
              <p className="text-2xl font-semibold tabular-nums text-sw-forest">
                <Currency amount={safeNumber(doctor.consultationFee)} />
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="space-y-4 p-card p-5 sm:p-6">
        <StepHeading step={1} total={2} title={t('appt.pickDate')} />
        {slots.length === 0 ? (
          <div className="space-y-3">
            <EmptyArt kind="calendar" title={t('appt.noSlots')} />
            <p className="mx-auto max-w-prose text-center text-base leading-relaxed text-sw-muted">
              {t(availability === 'NOT_PUBLISHED' ? 'appt.clinicConfirmsTiming' : 'appt.slotsFullNote')}
            </p>
            <div className="flex justify-center">
              <ArrowButton onClick={() => setView('doctors')}>
                {t('pat2.book.backToDoctors')}
              </ArrowButton>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {slots.map((day) => {
              const daySelected =
                !!selectedIso && (day.slots || []).some((s) => s.iso === selectedIso)
              return (
                <div
                  key={day.date}
                  className={`rounded-card border p-4 transition-colors ${
                    daySelected
                      ? 'border-sw-forest bg-sw-sage'
                      : 'border-sw-hairline bg-sw-card'
                  }`}
                >
                  <p className="mb-3 text-base font-semibold text-sw-forest">{dayLabel(day.date, day.dayLabel)}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(day.slots || []).map((s) => {
                      const selected = selectedIso === s.iso
                      return (
                        <button
                          key={s.iso}
                          type="button"
                          disabled={!s.available}
                          aria-pressed={selected}
                          onClick={() => setSelectedIso(s.iso)}
                          aria-label={`${dayLabel(day.date, day.dayLabel)} ${slotTime(s.iso, s.time)}`}
                          className={`min-h-12 rounded-full border px-1 text-base tabular-nums min-[400px]:px-2 font-medium tabular-nums transition-[color,background-color,border-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none ${
                            selected
                              ? 'border-sw-forest bg-sw-forest font-semibold text-sw-cream dark:border-sw-lime dark:bg-sw-lime dark:text-sw-forest'
                              : s.available
                                ? 'border-sw-hairline bg-sw-sage text-sw-forest hover:bg-sw-mint'
                                : 'cursor-not-allowed border-sw-hairline/60 bg-transparent text-sw-muted line-through'
                          } motion-safe:active:scale-[0.99]`}
                        >
                          {slotTime(s.iso, s.time)}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {allSlotsFull && (
        <div className="space-y-3 rounded-card border border-sw-olive/30 bg-sw-mint px-5 py-4 dark:bg-white/5" role="status">
          <p className="text-base leading-relaxed text-sw-forest dark:text-sw-cream">{t('appt.slotsFullNote')}</p>
          <ArrowButton onClick={() => setView('doctors')}>
            {t('pat2.book.backToDoctors')}
          </ArrowButton>
        </div>
      )}

      {/* No bookable slots (none published, or all full) = no dead
          step 2 / confirm bar (P2 honesty). */}
      {anySlotAvailable && (
      <>
      <section className="space-y-4 p-card p-5 sm:p-6">
        <StepHeading step={2} total={2} title={t('appt.consultationType')} />
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {TYPES.map((typ) => {
            const Icon = typ.icon
            const selected = type === typ.key
            return (
              <button
                key={typ.key}
                type="button"
                aria-pressed={selected}
                onClick={() => setType(typ.key)}
                className={`flex min-h-24 flex-col items-center justify-center gap-2 rounded-card border p-3 text-center text-base font-semibold leading-snug break-words sm:p-4 transition-[color,background-color,border-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none ${
                  selected
                    ? 'border-sw-forest bg-sw-mint text-sw-forest dark:border-sw-lime dark:bg-sw-lime'
                    : 'border-sw-hairline bg-sw-card text-sw-muted hover:bg-sw-sage'
                } motion-safe:active:scale-[0.99]`}
              >
                <Icon className="size-7" aria-hidden />
                {t(typ.label)}
              </button>
            )
          })}
        </div>

        <div className="space-y-2 border-t border-sw-hairline pt-5">
          <Label htmlFor="appt-reason" className="text-base font-semibold text-sw-forest">
            {t('appt.reasonLabel')}
          </Label>
          <Textarea
            id="appt-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder={t('pat.symptomsPlaceholder')}
            className="rounded-card border-input bg-sw-card px-5"
          />
        </div>
      </section>

      {/* Sticky summary + the one primary action (bottom-sheet feel on phone) */}
      <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-10 ms-14 min-[600px]:ms-0 min-[600px]:bottom-4 flex flex-col gap-3 rounded-card border border-sw-hairline bg-sw-card/95 p-4 shadow-float sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          {selectedIso ? (
            <p className="inline-flex items-center gap-2 text-base font-semibold text-sw-forest">
              <CheckCircle2 className="size-6 shrink-0 text-sw-olive" aria-hidden />
              {fmtDateTime(selectedIso)}
            </p>
          ) : (
            <p className="inline-flex items-center gap-2 text-base font-medium text-sw-muted">
              <Clock className="size-6 shrink-0 text-sw-olive" aria-hidden />
              {t('appt.pickDate')}
            </p>
          )}
          {doctor && (
            <p className="mt-1 text-base text-sw-muted">
              <span className="font-semibold text-sw-forest">{doctor.user?.name || ''}</span>
              {' · '}
              {t(TYPES.find((typ) => typ.key === type)?.label ?? 'appt.type.VIDEO')}
              {' · '}
              {t('appt.fee')}:{' '}
              <span className="font-semibold tabular-nums text-sw-forest">
                <Currency amount={safeNumber(doctor.consultationFee)} />
              </span>
            </p>
          )}
        </div>
        <p className="w-full text-base text-sw-muted">{t('pat.feePayLater')}</p>
        <ArrowButton
          onClick={handleSubmit}
          disabled={submitting || !selectedIso}
          className="w-full shrink-0 sm:w-auto"
        >
          <span className="inline-flex items-center gap-2">
            {submitting ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              <Calendar className="size-5" aria-hidden />
            )}
            {t('appt.confirmBooking')}
          </span>
        </ArrowButton>
      </div>
      </>
      )}
    </div>
  )
}
