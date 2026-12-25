'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  ArrowLeft,
  Beaker,
  Droplet,
  Clock,
  FlaskConical,
  Loader2,
  Home,
  MapPin,
  FileText,
} from 'lucide-react'
import { Currency } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDate, safeNumber, useInFlightGuard } from './kit'
import { BackButton } from '@/components/design/back-button'

interface Lab {
  id: string
  name: string
  address: string
  city: string | null
  homeCollection: boolean
  verificationStatus: string
}

interface LabTest {
  id: string
  name: string
  category: string
  description: string | null
  price: number
  fastingRequired: boolean
  reportTime: string | null
  sampleType: string | null
  labId: string
  lab?: Lab
}

export function LabBookingView() {
  const t = useT()
  const guard = useInFlightGuard()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)
  const testId = viewParams.testId

  const [test, setTest] = React.useState<LabTest | null>(null)
  const [lab, setLab] = React.useState<Lab | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const [scheduledDate, setScheduledDate] = React.useState('')
  const [scheduledTime, setScheduledTime] = React.useState('09:00')
  const [homeCollection, setHomeCollection] = React.useState(true)
  const [address, setAddress] = React.useState('')
  const [pincode, setPincode] = React.useState('')
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState('')

  // Keys pending in i18n packs (reported): English fallback, never raw key.
  const tx = (key: string, fallback: string) => {
    const v = t(key)
    return v === key ? fallback : v
  }
  const localDateStr = (offsetDays: number) => {
    const d = new Date()
    d.setDate(d.getDate() + offsetDays)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const dateChips = [
    { offset: 0, label: tx('pat2.labBook.today', 'Today') },
    { offset: 1, label: tx('pat2.labBook.tomorrow', 'Tomorrow') },
    { offset: 2, label: tx('pat2.labBook.dayAfter', 'Day after tomorrow') },
  ]
  const selectedDateTime =
    scheduledDate && scheduledTime ? new Date(`${scheduledDate}T${scheduledTime}:00`) : null
  const isPastTime =
    !!selectedDateTime && !Number.isNaN(selectedDateTime.getTime()) && selectedDateTime.getTime() <= Date.now()
  const pastTimeNote = tx(
    'pat2.labBook.pastTime',
    'That time has already passed — please pick a later time.',
  )

  const load = React.useCallback(async () => {
    if (!testId) {
      setError(t('pat.noTestSelected'))
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      // First find the test by iterating labs detail; cheaper: hit /labs and
      // /labs/{id}/tests — but we don't know labId from viewParams only.
      // Approach: use GET /labs (verified) then for each lab fetch tests until found.
      // Simpler: pass labId too in viewParams.
      const labId = viewParams.labId
      if (!labId) {
        setError(t('pat.noLabSelected'))
        setLoading(false)
        return
      }
      const data = await api.get<{ lab: Lab; tests: LabTest[] }>(`/labs/${labId}`)
      if (!data.lab) {
        setError(t('pat.testNotInLab'))
        return
      }
      setLab(data.lab)
      const found = (Array.isArray(data.tests) ? data.tests : []).find((x) => x.id === testId) || null
      if (!found) {
        setError(t('pat.testNotInLab'))
      } else {
        setTest({ ...found, lab: data.lab })
        setHomeCollection(Boolean(data.lab.homeCollection))
      }
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [testId, viewParams.labId])

  React.useEffect(() => { load() }, [load])

  const handleSubmit = async () => {
    if (!test || !lab) return
    if (!scheduledDate) { setFormError(t('pat.pickDate')); return }
    if (scheduledTime < '07:00' || scheduledTime > '20:00') {
      setFormError(t('pat.labTimeRange')); return
    }
    const when = new Date(`${scheduledDate}T${scheduledTime}:00`)
    if (Number.isNaN(when.getTime())) { setFormError(t('pat.invalidDateTime')); return }
    if (when.getTime() <= Date.now()) { setFormError(pastTimeNote); return }
    if (homeCollection && !address.trim()) {
      setFormError(t('pat.addressHomeCollection')); return
    }
    if ((homeCollection || pincode.trim()) && !/^[1-9]\d{5}$/.test(pincode.trim())) {
      setFormError(t('pat.validPincode')); return
    }
    setFormError('')
    const fullIso = when.toISOString()
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      const res = await api.post<{ order: any }>('/lab-orders', {
        testId: test.id,
        scheduledAt: fullIso,
        homeCollection,
        address: homeCollection ? address.trim() : null,
        pincode: pincode.trim() || null,
      })
      toast.success(t('lab.booked'), {
        description: `${test.name} • ${res.order?.orderCode || t('pat.orderPlacedShort')}`,
      })
      setView('lab-orders', { id: res.order?.id })
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  if (loading && !test) return <DesignLoadingState label={t('common.loading')} rows={3} />
  if (error) {
    return (
      <DesignErrorState
        title={testId ? t('common.error') : error}
        description={testId ? error : undefined}
        action={
          <span className="flex flex-wrap gap-2">
            {testId ? <ArrowButton onClick={load}>{t('common.retry')}</ArrowButton> : null}
            <ArrowButton onClick={() => setView('labs')}>
              {t('pat2.labBook.backToLabs')}
            </ArrowButton>
          </span>
        }
      />
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <header className="flex items-center gap-3">
        <BackButton onClick={() => setView('labs')}>{t('common.back')}</BackButton>
        <div>
          <Eyebrow>{t('pat2.labBook.eyebrow')}</Eyebrow>
          <h1 className="mt-1 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
            {t('lab.bookTestTitle')}
          </h1>
        </div>
      </header>

      {test && (
        <section className="p-focal-mint p-rise space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start gap-4">
            <span
              aria-hidden
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest"
            >
              <Beaker className="size-7" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl leading-snug font-semibold text-sw-forest">{test.name}</h2>
              <p className="mt-0.5 text-base capitalize text-sw-muted">{test.category}</p>
              {test.description && (
                <p className="mt-1.5 text-base leading-relaxed text-sw-muted">
                  {test.description}
                </p>
              )}
            </div>
            <div className="text-end">
              <p className="text-sm text-sw-muted">{t('lab.price')}</p>
              <p className="text-2xl font-semibold tabular-nums text-sw-forest">
                <Currency amount={safeNumber(test.price)} />
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <div className="rounded-card bg-sw-card p-3 text-center break-words sm:p-4">
              <Droplet className="mx-auto size-6 text-sw-olive" aria-hidden />
              <p className="mt-1.5 text-sm text-sw-muted">{t('lab.sampleType')}</p>
              <p className="text-base font-semibold capitalize text-sw-forest">
                {test.sampleType || '—'}
              </p>
            </div>
            <div className="rounded-card bg-sw-card p-3 text-center break-words sm:p-4">
              <Clock className="mx-auto size-6 text-sw-olive" aria-hidden />
              <p className="mt-1.5 text-base font-semibold text-sw-forest">
                {test.fastingRequired ? t('lab.fastingRequired') : t('lab.fastingNotRequired')}
              </p>
            </div>
            <div className="rounded-card bg-sw-card p-3 text-center break-words sm:p-4">
              <FileText className="mx-auto size-6 text-sw-olive" aria-hidden />
              <p className="mt-1.5 text-sm text-sw-muted">{t('lab.reportTime')}</p>
              <p className="text-base font-semibold text-sw-forest">{test.reportTime || '—'}</p>
            </div>
          </div>

          {lab && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-sw-forest/10 pt-4 text-base text-sw-muted">
              <FlaskConical className="size-5 text-sw-olive" aria-hidden />
              <span className="font-semibold text-sw-forest">{lab.name}</span>
              <span aria-hidden>·</span>
              <MapPin className="size-5 text-sw-olive" aria-hidden />
              <span className="min-w-0 truncate">
                {lab.address}
                {lab.city ? `, ${lab.city}` : ''}
              </span>
            </p>
          )}
        </section>
      )}

      <section className="space-y-5 p-card p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="lab-date" className="text-base font-semibold text-sw-forest">
              {t('lab.scheduledAt')}
            </Label>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('lab.scheduledAt')}>
              {dateChips.map((chip) => {
                const value = localDateStr(chip.offset)
                const selected = scheduledDate === value
                return (
                  <button
                    key={chip.offset}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setScheduledDate(value)}
                    className={`inline-flex min-h-12 items-center gap-1.5 rounded-full border px-4 text-base font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none ${
                      selected
                        ? 'border-sw-forest bg-sw-forest text-sw-cream dark:border-sw-lime dark:bg-sw-lime dark:text-sw-forest'
                        : 'border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage'
                    }`}
                  >
                    {chip.label}
                    <span className={selected ? 'text-sw-cream/80 dark:text-sw-forest/80' : 'text-sw-muted'}>
                      {fmtDate(`${value}T00:00:00`)}
                    </span>
                  </button>
                )
              })}
            </div>
            <Input
              id="lab-date"
              type="date"
              value={scheduledDate}
              onChange={(e) => setScheduledDate(e.target.value)}
              min={localDateStr(0)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lab-time" className="text-base font-semibold text-sw-forest">
              {t('pat.time')}
            </Label>
            <Input
              id="lab-time"
              type="time"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
              min="07:00"
              max="20:00"
              aria-invalid={isPastTime || undefined}
              aria-describedby={isPastTime ? 'lab-time-past' : undefined}
            />
            {isPastTime && (
              <p id="lab-time-past" role="alert" className="text-base font-medium text-destructive">
                {pastTimeNote}
              </p>
            )}
          </div>
        </div>

        <div
          className={`flex items-start justify-between gap-4 rounded-card border p-5 transition-colors ${
            homeCollection
              ? 'border-transparent bg-sw-mint'
              : 'border-sw-hairline bg-sw-card'
          }`}
        >
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest"
            >
              <Home className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="text-lg font-semibold text-sw-forest">
                {t('lab.homeCollectionToggle')}
              </p>
              <p className="mt-0.5 text-base leading-relaxed text-sw-muted">
                {t('lab.homeCollectionHint')}
              </p>
            </div>
          </div>
          <Switch
            checked={homeCollection}
            onCheckedChange={setHomeCollection}
            disabled={!lab?.homeCollection}
            aria-label={t('lab.homeCollectionToggle')}
            className="mt-1 min-h-12 shrink-0 border border-sw-olive/50 data-[state=checked]:border-transparent data-[state=checked]:bg-sw-forest data-[state=unchecked]:bg-sw-olive/45"
          />
        </div>
        {!lab?.homeCollection && (
          <p className="flex items-start gap-2.5 rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
            <MapPin className="mt-0.5 size-6 shrink-0 text-sw-olive" aria-hidden />
            {t('pat.noHomeCollection')}
          </p>
        )}

        {homeCollection && (
          <div className="grid gap-4">
            <div className="space-y-2">
              <Label htmlFor="lab-address" className="text-base font-semibold text-sw-forest">
                {t('lab.address')}
              </Label>
              <Input
                id="lab-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t('pat2.labBook.addressPlaceholder')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lab-pincode" className="text-base font-semibold text-sw-forest">
                {t('lab.pincode')}
              </Label>
              <Input
                id="lab-pincode"
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={t('pat2.labBook.pincodePlaceholder')}
                inputMode="numeric"
              />
            </div>
          </div>
        )}
      </section>

      <div className="space-y-1.5 text-base text-sw-muted">
        <p>{t('pat.labSlotNote')}</p>
        <p>{t('pat.labPayNote')}</p>
        {formError && <p role="alert" className="font-semibold text-destructive">{formError}</p>}
      </div>

      {/* Sticky summary + the one primary action */}
      <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-10 ms-14 min-[600px]:ms-0 min-[600px]:bottom-4 flex flex-col gap-3 rounded-card border border-sw-hairline bg-sw-card/95 p-4 shadow-float sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <p className="inline-flex items-center gap-2 text-base font-medium text-sw-muted">
            {homeCollection ? (
              <Home className="size-5 text-sw-olive" aria-hidden />
            ) : (
              <MapPin className="size-5 text-sw-olive" aria-hidden />
            )}
            {homeCollection ? t('lab.homeCollection') : t('pat.labVisit')}
          </p>
          <p className="mt-0.5 text-2xl font-semibold tabular-nums text-sw-forest">
            <Currency amount={test?.price || 0} />
          </p>
        </div>
        <ArrowButton
          onClick={handleSubmit}
          disabled={submitting}
          className="w-full shrink-0 sm:w-auto"
        >
          <span className="inline-flex items-center gap-2">
            {submitting ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              <FlaskConical className="size-5" aria-hidden />
            )}
            {t('lab.confirmBooking')}
          </span>
        </ArrowButton>
      </div>
    </div>
  )
}
