'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft, Loader2, PlusCircle, X, AlertTriangle, ShieldCheck, Pill, User,
  Calendar, FileText, Info, CheckCircle2,
} from 'lucide-react'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { cardClass, focusRing, PageHead, pillButtonClass } from './shared'

interface Medicine {
  id: string
  name: string
  genericName: string | null
  manufacturer: string | null
  prescriptionRequired: boolean
}

interface RxItem {
  medicineName: string
  strength: string
  dosage: string
  frequency: string
  duration: string
  quantity: number
  instructions: string
}

interface KnownPatient {
  patientId: string
  name: string
}

interface Prescription {
  id: string
  patient?: { id: string; user?: { name: string } | null } | null
}

const FREQUENCY_OPTIONS = ['OD', 'BD', 'TDS', 'QID', 'HS', 'SOS', 'STAT'] as const

const selectTriggerClass =
  'w-full rounded-full border border-sw-hairline bg-sw-card px-5 shadow-none focus-visible:border-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/40'

function emptyItem(): RxItem {
  return { medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }
}

function todayISODate() {
  const d = new Date()
  const off = d.getTimezoneOffset()
  const local = new Date(d.getTime() - off * 60 * 1000)
  return local.toISOString().slice(0, 10)
}

export function DocCreateRx() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)

  const [medicines, setMedicines] = React.useState<Medicine[]>([])
  const [clinics, setClinics] = React.useState<any[]>([])
  const [routeToClinic, setRouteToClinic] = React.useState<boolean>(false)
  const [routedPharmacyId, setRoutedPharmacyId] = React.useState<string>('none')
  const [discountAmount, setDiscountAmount] = React.useState<number>(0)
  const [knownPatients, setKnownPatients] = React.useState<KnownPatient[]>([])
  // New-patient link (item 27): patient phone + OTP consent.
  const [linkPhone, setLinkPhone] = React.useState('')
  const [linkOtp, setLinkOtp] = React.useState('')
  const [linkStep, setLinkStep] = React.useState<'phone' | 'otp'>('phone')
  const [linkBusy, setLinkBusy] = React.useState(false)
  const [initLoading, setInitLoading] = React.useState(true)
  const [initError, setInitError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  // form state
  const [patientId, setPatientId] = React.useState<string>('')
  const [patientName, setPatientName] = React.useState<string>('')
  const [lookupUsed, setLookupUsed] = React.useState<boolean>(false)
  const [issuedAt, setIssuedAt] = React.useState<string>(todayISODate())
  const [notes, setNotes] = React.useState<string>('')
  const [items, setItems] = React.useState<RxItem[]>([emptyItem()])
  // Dose chips (showcase Rx builder): tap, don't type. Chips write the
  // same frequency / duration / instructions fields the form submits.
  const [doseChips, setDoseChips] = React.useState<Record<number, { morning: boolean; afternoon: boolean; night: boolean; afterFood: boolean }>>({})
  const chipsFor = (i: number) => doseChips[i] || { morning: false, afternoon: false, night: false, afterFood: false }
  const toggleDoseChip = (i: number, key: 'morning' | 'afternoon' | 'night' | 'afterFood') => {
    const next = { ...chipsFor(i), [key]: !chipsFor(i)[key] }
    setDoseChips((p) => ({ ...p, [i]: next }))
    const times = [next.morning, next.afternoon, next.night].filter(Boolean).length
    const freq = times === 3 ? 'TDS' : times === 2 ? 'BD' : next.night && times === 1 ? 'HS' : times === 1 ? 'OD' : ''
    handleItemChange(i, 'frequency', freq)
    const food = t('pro3.doc.create.chipAfterFood')
    const current = items[i]?.instructions || ''
    const cleaned = current.replace(food, '').replace('After food', '').replace('खाने के बाद', '').replace(/^[,\s]+|[,\s]+$/g, '')
    handleItemChange(i, 'instructions', next.afterFood ? (cleaned ? `${cleaned}, ${food}` : food) : cleaned)
  }

  const loadInit = React.useCallback(async () => {
    setInitLoading(true)
    setInitError(null)
    try {
            const [medsRes, rxRes, clinicRes, apptRes] = await Promise.all([
        api.get<{ items: Medicine[] }>('/medicines?limit=200'),
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ clinics: any[] }>('/doctor/clinic'),
        // Appointment patients are selectable for a first prescription too.
        api.get<{ items: any[] }>('/appointments').catch(() => ({ items: [] as any[] })),
      ])
      setMedicines(medsRes?.items || [])
      const myClinics = clinicRes?.clinics || []
      setClinics(myClinics)
      if (myClinics.length > 0) {
        setRouteToClinic(true)
        setRoutedPharmacyId(myClinics[0].id)
      }
      // Build unique patient list from existing prescriptions + appointments
      const map = new Map<string, string>()
      for (const p of rxRes?.items || []) {
        const pid = p.patient?.id
        const name = p.patient?.user?.name
        if (pid && name && !map.has(pid)) map.set(pid, name)
      }
      for (const a of apptRes?.items || []) {
        const pid = a.patientId || a.patient?.id
        const name = a.patient?.user?.name
        if (pid && name && !map.has(pid)) map.set(pid, name)
      }
      const list = Array.from(map.entries()).map(([patientId, name]) => ({ patientId, name }))
      list.sort((a, b) => a.name.localeCompare(b.name))
      setKnownPatients(list)
    } catch (e: any) {
      setInitError(e.message)
      toast.error(e.message)
    } finally {
      setInitLoading(false)
    }
  }, [])

  React.useEffect(() => { loadInit() }, [loadInit])

  const handleAddItem = () => setItems((p) => [...p, emptyItem()])
  const handleRemoveItem = (i: number) => setItems((p) => p.filter((_, idx) => idx !== i))
  const handleItemChange = (i: number, field: keyof RxItem, value: string | number) =>
    setItems((p) => p.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)))

  const onPatientSelect = (pid: string) => {
    const found = knownPatients.find((p) => p.patientId === pid)
    setPatientId(pid)
    setPatientName(found?.name || '')
    setLookupUsed(true)
  }

  const onPatientNameChange = (name: string) => {
    setPatientName(name)
    // Patient safety: any free-text edit breaks the link to the selected
    // patient record. Never keep (or guess) a patientId for a typed name —
    // the doctor must explicitly select the patient again.
    setPatientId('')
    setLookupUsed(false)
  }

  const requestLinkOtp = async () => {
    if (!linkPhone.trim()) return
    setLinkBusy(true)
    try {
      await api.post('/doctor/patient-link', { action: 'request-otp', phone: linkPhone.trim() })
      setLinkStep('otp')
      toast.success(t('pro3.doc.create.linkOtpSent'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setLinkBusy(false)
    }
  }

  const verifyLinkOtp = async () => {
    if (!linkOtp.trim()) return
    setLinkBusy(true)
    try {
      const res = await api.post<{ patientId: string; patientName: string }>(
        '/doctor/patient-link',
        { action: 'verify-otp', phone: linkPhone.trim(), otp: linkOtp.trim() },
      )
      setKnownPatients((prev) =>
        prev.some((p) => p.patientId === res.patientId)
          ? prev
          : [...prev, { patientId: res.patientId, name: res.patientName }].sort((a, b) => a.name.localeCompare(b.name)),
      )
      setPatientId(res.patientId)
      setPatientName(res.patientName)
      setLookupUsed(true)
      setLinkOtp('')
      setLinkStep('phone')
      toast.success(t('pro3.doc.create.linkDone'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setLinkBusy(false)
    }
  }

  const handleSubmit = async () => {
    const validItems = items.filter((it) => it.medicineName.trim())
    if (validItems.length === 0) {
      toast.error(t('pro3.doc.create.errorNoMedicine'))
      return
    }
    if (!patientName.trim()) {
      toast.error(t('pro3.doc.create.errorNoPatient'))
      return
    }
    // Patient safety: a prescription may only be issued to an explicitly
    // selected existing patient whose record matches the name shown.
    // Never attribute a typed name to another patient's ID.
    const selectedPatient = knownPatients.find((p) => p.patientId === patientId)
    if (!lookupUsed || !patientId || !selectedPatient ||
        selectedPatient.name.trim().toLowerCase() !== patientName.trim().toLowerCase()) {
      toast.error(t('pro3.doc.create.errorSelectPatient'))
      return
    }
    const resolvedPatientId = selectedPatient.patientId
    if (!session?.doctorId) {
      toast.error(t('pro3.doc.create.errorNoDoctorProfile'))
      return
    }

    setSubmitting(true)
    try {
      await api.post('/prescriptions', {
        patientId: resolvedPatientId,
        doctorName: session.name,
        issuedAt: issuedAt || todayISODate(),
        notes: notes || undefined,
        routedPharmacyId: routeToClinic && routedPharmacyId !== 'none' ? routedPharmacyId : undefined,
        discountAmount: discountAmount || 0,
        items: validItems.map((it) => ({
          medicineName: it.medicineName,
          strength: it.strength || null,
          dosage: it.dosage || null,
          frequency: it.frequency || null,
          duration: it.duration || null,
          quantity: it.quantity || null,
          instructions: it.instructions || null,
        })),
      })
      toast.success(t('pro3.doc.create.success'))
      setView('doc-prescriptions')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (initLoading) return <DesignLoadingState label={t('pro3.doc.create.loading')} rows={3} />
  if (initError) {
    return (
      <DesignErrorState
        title={t('pro3.doc.create.loadErrorTitle')}
        description={initError}
        action={<ArrowButton onClick={loadInit}>{t('common.retry')}</ArrowButton>}
      />
    )
  }

  return (
    <div className="space-y-4 pb-4 text-sw-ink">
      <button
        type="button"
        onClick={() => setView('doc-prescriptions')}
        className={pillButtonClass}
      >
        <ArrowLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        {t('common.back')}
      </button>

      <PageHead
        eyebrow={t('pro3.doc.create.eyebrow')}
        title={t('pro3.doc.create.title')}
        accent={t('pro3.doc.create.accent')}
        sub={t('pro3.doc.create.sub')}
      />

      {/* Safety notice */}
      <div
        className="flex items-start gap-3 rounded-[22px] border border-destructive/40 bg-destructive/10 p-5 sm:p-6"
        role="alert"
      >
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-card text-destructive">
          <ShieldCheck className="size-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-bold text-destructive">
            <AlertTriangle className="size-5 shrink-0" aria-hidden />
            {t('pro3.doc.create.safetyTitle')}
          </p>
          <p className="mt-1 text-base leading-relaxed text-sw-ink">
            {t('pro3.doc.create.safetyBody')}
          </p>
        </div>
      </div>

      {/* Patient card */}
      <section className={cardClass}>
        <div className="mb-4">
          <h2 className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
            <User className="size-6 text-sw-olive" aria-hidden />
            {t('pro3.doc.common.patientFallback')}
          </h2>
          <p className="mt-1 text-base leading-relaxed text-sw-muted">
            {t('pro3.doc.create.patientCaption')}
          </p>
        </div>
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="patient-select">
                {t('pro3.doc.create.selectPatient')}
              </Label>
              {knownPatients.length === 0 ? (
                <p className="rounded-[20px] border border-dashed border-sw-olive/60 bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-muted">
                  {t('pro3.doc.create.noKnownPatients')}
                </p>
              ) : (
                <Select value={lookupUsed ? patientId : ''} onValueChange={onPatientSelect}>
                  <SelectTrigger id="patient-select" className={selectTriggerClass}>
                    <SelectValue placeholder={t('pro3.doc.create.selectPatientPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent className="max-h-72 rounded-[20px] border-sw-hairline">
                    {knownPatients.map((p) => (
                      <SelectItem key={p.patientId} value={p.patientId} className="min-h-12 text-base">
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="patient-name">
                {t('pro3.doc.create.patientName')} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="patient-name"
                value={patientName}
                onChange={(e) => onPatientNameChange(e.target.value)}
                placeholder={t('pro3.doc.create.patientNamePlaceholder')}
                aria-label={t('pro3.doc.create.patientName')}
              />
              <p className="text-base leading-relaxed">
                {lookupUsed && patientId ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sw-forest">
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                    {t('pro3.doc.create.linkedPatient')}
                  </span>
                ) : (
                  <span className="font-medium text-destructive">
                    {t('pro3.doc.create.notSelected')}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* New patient: link by patient OTP consent (no phone search) */}
          <div className="rounded-[20px] border border-dashed border-sw-olive/60 bg-sw-sage px-4 py-4">
            <p className="text-sm font-extrabold text-sw-forest">{t('pro3.doc.create.linkTitle')}</p>
            <p className="mt-1 text-base leading-relaxed text-sw-muted">{t('pro3.doc.create.linkHint')}</p>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-48 flex-1 space-y-2">
                <Label htmlFor="link-phone">{t('pro3.doc.create.linkPhone')}</Label>
                <Input
                  id="link-phone"
                  inputMode="tel"
                  autoComplete="tel"
                  value={linkPhone}
                  onChange={(e) => { setLinkPhone(e.target.value); setLinkStep('phone') }}
                  placeholder={t('pro3.doc.create.linkPhonePlaceholder')}
                />
              </div>
              {linkStep === 'otp' && (
                <div className="min-w-36 flex-1 space-y-2 sm:flex-none">
                  <Label htmlFor="link-otp">{t('pro3.doc.create.linkOtp')}</Label>
                  <Input
                    id="link-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={linkOtp}
                    onChange={(e) => setLinkOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                  />
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                className="min-h-12 w-full px-5 min-[600px]:w-auto"
                disabled={linkBusy || !linkPhone.trim() || (linkStep === 'otp' && linkOtp.length !== 6)}
                onClick={linkStep === 'phone' ? requestLinkOtp : verifyLinkOtp}
              >
                {linkBusy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
                {linkStep === 'phone' ? t('pro3.doc.create.linkSendOtp') : t('pro3.doc.create.linkVerify')}
              </Button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rx-issued">
                <Calendar className="size-5 text-sw-olive" aria-hidden />
                {t('pro3.doc.create.issuedDate')} <span className="text-destructive">*</span>
              </Label>
              <Input
                id="rx-issued"
                type="date"
                value={issuedAt}
                onChange={(e) => setIssuedAt(e.target.value)}
                max={todayISODate()}
              />
            </div>
            <div className="space-y-2 rounded-[20px] bg-sw-mint p-4">
              <Label htmlFor="rx-notes">{t('rx.notes')}</Label>
              <Textarea
                id="rx-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pro3.doc.create.notesPlaceholder')}
                rows={2}
                className="rounded-[20px] border border-sw-hairline bg-sw-card px-5 shadow-none placeholder:text-sw-muted focus-visible:border-sw-forest focus-visible:ring-sw-olive/40"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Items card */}
      <section className={cardClass}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
              <Pill className="size-6 text-sw-olive" aria-hidden />
              {t('rx.items')} <span className="text-destructive">*</span>
            </h2>
            <p className="mt-1 text-base leading-relaxed text-sw-muted">
              {t('pro3.doc.create.itemsCaption')}
            </p>
          </div>
          <button type="button" onClick={handleAddItem} className={pillButtonClass}>
            <PlusCircle className="size-5" aria-hidden />
            {t('pro3.doc.create.addItem')}
          </button>
        </div>

        <div className="space-y-4">
          <datalist id="med-catalog">
            {medicines.map((m) => (
              <option key={m.id} value={m.name}>
                {m.genericName ? `${m.genericName} • ${m.manufacturer || ''}` : (m.manufacturer || '')}
              </option>
            ))}
          </datalist>

          {items.map((it, i) => (
            <div key={i} className="space-y-4 rounded-[20px] border border-sw-hairline bg-sw-card p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-base font-semibold text-sw-forest">
                  <span
                    aria-hidden
                    className="flex size-10 items-center justify-center rounded-full bg-sw-mint text-base font-semibold tabular-nums"
                  >
                    {i + 1}
                  </span>
                  <FileText className="size-5 text-sw-olive" aria-hidden />
                  {t('pro3.doc.create.itemLabel', { n: i + 1 })}
                  <span className="rounded-full border border-sw-hairline bg-sw-card px-3 py-1 text-[13px] font-extrabold tabular-nums text-sw-forest">
                    {it.quantity} {t('pro3.doc.create.quantity')}
                  </span>
                </span>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveItem(i)}
                    aria-label={t('pro3.doc.create.removeItem', { n: i + 1 })}
                    className={`flex size-12 items-center justify-center rounded-full border border-sw-hairline bg-sw-card text-destructive transition-[color,background-color,transform] motion-safe:active:scale-[0.98] hover:bg-destructive/10 ${focusRing}`}
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor={`med-name-${i}`}>
                  {t('pro3.doc.rx.medicine')} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id={`med-name-${i}`}
                  list="med-catalog"
                  value={it.medicineName}
                  onChange={(e) => handleItemChange(i, 'medicineName', e.target.value)}
                  placeholder={t('pro3.doc.create.medicinePlaceholder')}
                  aria-label={t('pro3.doc.create.itemMedicineLabel', { n: i + 1 })}
                />
              </div>

              {/* Dose chips — Morning / Afternoon / Night / After food / days */}
              <div>
                <div className="flex flex-wrap gap-2" role="group" aria-label={t('pro3.doc.rx.frequency')}>
                  {([
                    ['morning', t('pro3.doc.create.chipMorning')],
                    ['afternoon', t('pro3.doc.create.chipAfternoon')],
                    ['night', t('pro3.doc.create.chipNight')],
                    ['afterFood', t('pro3.doc.create.chipAfterFood')],
                  ] as const).map(([key, label]) => {
                    const on = chipsFor(i)[key]
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleDoseChip(i, key)}
                        className={`inline-flex min-h-12 items-center rounded-full border px-4 text-base font-bold transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.98] ${focusRing} ${on ? 'border-sw-forest bg-sw-forest text-sw-cream' : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'}`}
                      >
                        {label}
                      </button>
                    )
                  })}
                  {[3, 5, 7, 30].map((n) => {
                    const on = it.duration.startsWith(String(n))
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={on}
                        onClick={() => handleItemChange(i, 'duration', t('pro3.doc.create.chipDays', { n }))}
                        className={`inline-flex min-h-12 items-center rounded-full border px-4 text-base font-bold tabular-nums transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.98] ${focusRing} ${on ? 'border-sw-forest bg-sw-forest text-sw-cream' : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'}`}
                      >
                        {t('pro3.doc.create.chipDays', { n })}
                      </button>
                    )
                  })}
                </div>
                {(chipsFor(i).morning || chipsFor(i).afternoon || chipsFor(i).night || chipsFor(i).afterFood || it.duration) && (
                  <p className="mt-3 text-sm leading-relaxed text-sw-muted">
                    {t('pro3.doc.create.patientSees')}:{' '}
                    <span className="font-semibold text-sw-forest">
                      {[
                        chipsFor(i).morning ? t('pro3.doc.create.chipMorning') : null,
                        chipsFor(i).afternoon ? t('pro3.doc.create.chipAfternoon') : null,
                        chipsFor(i).night ? t('pro3.doc.create.chipNight') : null,
                        chipsFor(i).afterFood ? t('pro3.doc.create.chipAfterFood') : null,
                        it.duration || null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid gap-3 min-[600px]:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor={`med-strength-${i}`}>{t('pro3.doc.create.strength')}</Label>
                  <Input
                    id={`med-strength-${i}`}
                    value={it.strength}
                    onChange={(e) => handleItemChange(i, 'strength', e.target.value)}
                    placeholder={t('pro3.doc.create.strengthPlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-dosage-${i}`}>{t('pro3.doc.rx.dosage')}</Label>
                  <Input
                    id={`med-dosage-${i}`}
                    value={it.dosage}
                    onChange={(e) => handleItemChange(i, 'dosage', e.target.value)}
                    placeholder={t('pro3.doc.create.dosagePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-freq-${i}`}>{t('pro3.doc.rx.frequency')}</Label>
                  <Select
                    value={it.frequency}
                    onValueChange={(v) => handleItemChange(i, 'frequency', v)}
                  >
                    <SelectTrigger id={`med-freq-${i}`} className={selectTriggerClass}>
                      <SelectValue placeholder={t('pro3.doc.create.frequencyPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent className="rounded-[20px] border-sw-hairline">
                      {FREQUENCY_OPTIONS.map((f) => (
                        <SelectItem key={f} value={f} className="min-h-12 text-base">
                          <span className="font-semibold">{f}</span>
                          <span className="ms-2 text-sm text-sw-muted">
                            {t(`pro3.doc.create.freqHint.${f}`)}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-duration-${i}`}>{t('pro3.doc.rx.duration')}</Label>
                  <Input
                    id={`med-duration-${i}`}
                    value={it.duration}
                    onChange={(e) => handleItemChange(i, 'duration', e.target.value)}
                    placeholder={t('pro3.doc.create.durationPlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-qty-${i}`}>{t('pro3.doc.create.quantity')}</Label>
                  <Input
                    id={`med-qty-${i}`}
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) => handleItemChange(i, 'quantity', parseInt(e.target.value) || 1)}
                    placeholder="10"
                  />
                </div>
                <div className="space-y-2 min-[600px]:col-span-2 lg:col-span-1">
                  <Label htmlFor={`med-instr-${i}`}>{t('pro3.doc.create.instructions')}</Label>
                  <Input
                    id={`med-instr-${i}`}
                    value={it.instructions}
                    onChange={(e) => handleItemChange(i, 'instructions', e.target.value)}
                    placeholder={t('pro3.doc.create.instructionsPlaceholder')}
                  />
                </div>
              </div>
            </div>
          ))}

          {items.length === 0 && (
            <p className="rounded-[20px] border border-dashed border-sw-olive/60 bg-sw-sage px-4 py-6 text-center text-base text-sw-muted">
              {t('pro3.doc.create.noItems')}
            </p>
          )}
        </div>
      </section>

      {/* Action footer */}
      <div className="sticky bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-10 flex flex-col-reverse gap-3 rounded-[22px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] sm:flex-row sm:justify-end min-[600px]:bottom-4">
        <Button
          variant="outline"
          size="sm"
          className="min-h-14 px-6"
          onClick={() => setView('doc-prescriptions')}
          disabled={submitting}
        >
          {t('common.cancel')}
        </Button>
        <ArrowButton
          onClick={handleSubmit}
          disabled={submitting}
          aria-label={t('pro3.doc.create.issue')}
          className="min-h-14 flex-1 justify-between ps-6 text-base font-extrabold sm:flex-none"
        >
          {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
          {t('pro3.doc.create.issue')}
        </ArrowButton>
      </div>

      {/* Helper note */}
      <p className="flex items-start gap-3 rounded-[20px] bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-ink">
        <Info className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
        <span>
          <span className="font-semibold text-sw-forest">
            {t('pro3.doc.create.auditLabel')}{' '}
          </span>
          {t('pro3.doc.create.auditBefore')}{' '}
          <Sticker tone="sage" className="align-middle">PRESCRIPTION_CREATED</Sticker>{' '}
          {t('pro3.doc.create.auditMiddle')}{' '}
          <Sticker tone="sage" className="align-middle">VERIFIED</Sticker>{' '}
          {t('pro3.doc.create.auditAfter')}
        </span>
      </p>
    </div>
  )
}
