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
  Calendar, FileText, Info, CheckCircle2, Sunrise, Sun, Moon, UtensilsCrossed, Minus, Plus,
} from 'lucide-react'
import { Sticker } from '@/components/design/sticker'
import { ArrowButton } from '@/components/design/arrow-button'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { toast } from 'sonner'
import { cardClass, fmtDate, focusRing, PageHead, pillButtonClass, PrescriptionPaper, useInFlightGuard } from './shared'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { ProgressRing } from '@/components/design/progress-ring'
import { Timeline } from '@/components/design/timeline'
import { EmptyArt } from '@/components/design/empty-art'
import { friendlyError } from '@/lib/friendly-error'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { BackButton } from '@/components/design/back-button'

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
  'w-full rounded-2xl border border-input bg-sw-card px-5 shadow-none focus-visible:border-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/40'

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
  const [knownPatients, setKnownPatients] = React.useState<KnownPatient[]>([])
  // New-patient link (item 27): patient phone + OTP consent.
  const [linkPhone, setLinkPhone] = React.useState('')
  const [linkOtp, setLinkOtp] = React.useState('')
  const [linkStep, setLinkStep] = React.useState<'phone' | 'otp'>('phone')
  const [linkBusy, setLinkBusy] = React.useState(false)
  const [initLoading, setInitLoading] = React.useState(true)
  const [initError, setInitError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  // Persistent inline copy of the validation error (toast vanishes);
  // cleared as soon as the doctor edits patient/items.
  const [submitError, setSubmitError] = React.useState<string | null>(null)

  // form state
  const [patientId, setPatientId] = React.useState<string>('')
  const [patientName, setPatientName] = React.useState<string>('')
  const [lookupUsed, setLookupUsed] = React.useState<boolean>(false)
  const [issuedAt, setIssuedAt] = React.useState<string>(todayISODate())
  const [notes, setNotes] = React.useState<string>('')
  const [allergy, setAllergy] = React.useState('')
  const [diagnosis, setDiagnosis] = React.useState('')
  const [weightKg, setWeightKg] = React.useState('')
  const [cancelConfirm, setCancelConfirm] = React.useState(false)
  const [medQuery, setMedQuery] = React.useState('')
  const [medSearchError, setMedSearchError] = React.useState(false)
  const [draftRestored, setDraftRestored] = React.useState(false)
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const initialMedicines = React.useRef<Medicine[]>([])
  const medSearchSeq = React.useRef(0)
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
    if (!guard.acquire('init')) return
    setInitLoading(true)
    setInitError(null)
    try {
            const [medsRes, rxRes, clinicRes, apptRes] = await Promise.all([
        api.get<{ items: Medicine[] }>('/medicines?limit=50'),
        api.get<{ items: Prescription[] }>('/prescriptions').catch(() => ({ items: [] as Prescription[] })),
        api.get<{ clinics: any[] }>('/doctor/clinic').catch(() => ({ clinics: [] as any[] })),
        // Appointment patients are selectable for a first prescription too.
        api.get<{ items: any[] }>('/appointments').catch(() => ({ items: [] as any[] })),
      ])
      setMedicines((medsRes?.items || []).filter(Boolean))
      initialMedicines.current = (medsRes?.items || []).filter(Boolean)
      const myClinics = (clinicRes?.clinics || []).filter(Boolean)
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
    } catch (e) {
      setInitError(friendlyError(e))
      toast.error(friendlyError(e))
    } finally {
      guard.release('init')
      setInitLoading(false)
    }
  }, [guard])

  React.useEffect(() => { loadInit() }, [loadInit])

  // Medicine search hits the full catalogue, not the first 200 (#49).
  React.useEffect(() => {
    const q = medQuery.trim()
    if (!q) {
      medSearchSeq.current += 1
      if (initialMedicines.current.length) setMedicines(initialMedicines.current)
      setMedSearchError(false)
      return
    }
    const seq = ++medSearchSeq.current
    const timer = setTimeout(() => {
      api.get<{ items: Medicine[] }>(`/medicines?limit=50&q=${encodeURIComponent(q)}`)
        .then((d) => { if (medSearchSeq.current === seq) { setMedicines((d.items || []).filter(Boolean)); setMedSearchError(false) } })
        .catch(() => { if (medSearchSeq.current === seq) setMedSearchError(true) })
    }, 300)
    return () => clearTimeout(timer)
  }, [medQuery])

  // Draft: restore once, then keep saving on this device (#97).
  const draftLoaded = React.useRef(false)
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem('swasth-rx-draft')
      if (raw) {
        const d = JSON.parse(raw)
        // Expiry: a stale draft from another day/doctor must not resurface.
        if (typeof d.savedAt === 'number' && Date.now() - d.savedAt > 7 * 24 * 60 * 60 * 1000) {
          localStorage.removeItem('swasth-rx-draft')
        } else if (Array.isArray(d.items)) {
          const clean: RxItem[] = d.items.filter(Boolean).map((it: any) => ({
            medicineName: String(it.medicineName ?? ''), strength: String(it.strength ?? ''),
            dosage: String(it.dosage ?? ''), frequency: String(it.frequency ?? ''),
            duration: String(it.duration ?? ''), instructions: String(it.instructions ?? ''),
            quantity: Math.min(999, Math.max(1, Math.floor(Number(it.quantity)) || 1)),
          }))
          if (clean.some((it) => it.medicineName.trim()) || d.notes || d.diagnosis || d.allergy) {
            if (clean.length) setItems(clean)
            setNotes(String(d.notes ?? '')); setAllergy(String(d.allergy ?? ''))
            setDiagnosis(String(d.diagnosis ?? '')); setWeightKg(String(d.weightKg ?? ''))
            setDraftRestored(true)
            toast.info(t('fix3.draftRestored'))
          }
        }
      }
    } catch {}
    draftLoaded.current = true
  }, [])
  React.useEffect(() => {
    if (!draftLoaded.current) return
    try {
      const empty = !items.some((it) => it.medicineName.trim()) && !notes && !allergy && !diagnosis && !weightKg
      if (empty) localStorage.removeItem('swasth-rx-draft')
      else localStorage.setItem('swasth-rx-draft', JSON.stringify({ items, notes, allergy, diagnosis, weightKg, savedAt: Date.now() }))
    } catch {}
  }, [items, notes, allergy, diagnosis, weightKg])
  const clearDraft = () => {
    try { localStorage.removeItem('swasth-rx-draft') } catch {}
    setDraftRestored(false)
    setItems([emptyItem()]); setNotes(''); setAllergy(''); setDiagnosis(''); setWeightKg(''); setDoseChips({})
  }

  const handleAddItem = () => setItems((p) => [...p, emptyItem()])
  const handleRemoveItem = async (i: number) => {
    const name = items[i]?.medicineName?.trim()
    if (name && !(await confirm(`${name} — ${t('pro3.doc.create.removeItem', { n: i + 1 })}?`, { destructive: true }))) return
    setItems((p) => p.filter((_, idx) => idx !== i))
    setDoseChips((p) => {
      const next: typeof p = {}
      for (const [k, v] of Object.entries(p)) {
        const idx = Number(k)
        if (idx < i) next[idx] = v
        else if (idx > i) next[idx - 1] = v
      }
      return next
    })
  }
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
    const digits = linkPhone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
    if (!/^[6-9]\d{9}$/.test(digits)) {
      toast.error(t('pro3.doc.create.linkPhone'))
      document.getElementById('link-phone')?.focus()
      return
    }
    if (!guard.acquire('link')) return
    setLinkBusy(true)
    try {
      await api.post('/doctor/patient-link', { action: 'request-otp', phone: linkPhone.trim() })
      setLinkStep('otp')
      toast.success(t('pro3.doc.create.linkOtpSent'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.release('link')
      setLinkBusy(false)
    }
  }

  const verifyLinkOtp = async () => {
    if (linkOtp.length !== 6 || !guard.acquire('link')) return
    setLinkBusy(true)
    try {
      const res = await api.post<{ patientId: string; patientName: string }>(
        '/doctor/patient-link',
        { action: 'verify-otp', phone: linkPhone.trim(), otp: linkOtp.trim() },
      )
      setKnownPatients((prev) =>
        !res?.patientId || prev.some((p) => p.patientId === res.patientId)
          ? prev
          : [...prev, { patientId: res.patientId, name: res.patientName || '' }].sort((a, b) => a.name.localeCompare(b.name)),
      )
      setPatientId(res.patientId)
      setPatientName(res.patientName)
      setLookupUsed(true)
      setLinkOtp('')
      setLinkStep('phone')
      toast.success(t('pro3.doc.create.linkDone'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.release('link')
      setLinkBusy(false)
    }
  }

  const failSubmit = (message: string, focusId?: string) => {
    setSubmitError(message)
    toast.error(message)
    if (focusId) document.getElementById(focusId)?.focus()
  }

  const handleSubmit = async () => {
    if (!guard.acquire('submit')) return
    try { await submitInner() } finally { guard.release('submit') }
  }
  const submitInner = async () => {
    setSubmitError(null)
    const validItems = items.filter((it) => it.medicineName.trim())
    if (validItems.length === 0) {
      failSubmit(t('pro3.doc.create.errorNoMedicine'), 'med-name-0')
      return
    }
    if (!patientName.trim()) {
      failSubmit(t('pro3.doc.create.errorNoPatient'), 'patient-name')
      return
    }
    // Patient safety: a prescription may only be issued to an explicitly
    // selected existing patient whose record matches the name shown.
    // Never attribute a typed name to another patient's ID.
    const selectedPatient = knownPatients.find((p) => p.patientId === patientId)
    if (!lookupUsed || !patientId || !selectedPatient ||
        selectedPatient.name.trim().toLowerCase() !== patientName.trim().toLowerCase()) {
      failSubmit(t('pro3.doc.create.errorSelectPatient'), 'patient-select')
      return
    }
    const resolvedPatientId = selectedPatient.patientId
    // P0 (#93): no dose-less prescription leaves this screen.
    for (let i = 0; i < validItems.length; i++) {
      const it = validItems[i]
      if (!it.strength.trim()) { failSubmit(t('fix3.rxStrengthRequired'), `med-strength-${items.indexOf(it)}`); return }
      if (!it.dosage.trim() || !it.frequency.trim() || !it.duration.trim()) {
        failSubmit(t('fix3.rxDoseRequired'), `med-dosage-${items.indexOf(it)}`); return
      }
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 999) {
        failSubmit(t('fix3.rxQtyRange'), `med-qty-${items.indexOf(it)}`); return
      }
    }
    const names = validItems.map((it) => it.medicineName.trim().toLowerCase())
    if (new Set(names).size !== names.length) { failSubmit(t('fix3.rxDuplicate')); return }
    if (!allergy.trim()) { failSubmit(t('fix3.allergyRequired'), 'rx-allergy'); return }
    if (!diagnosis.trim()) { failSubmit(t('fix3.diagnosisRequired'), 'rx-diagnosis'); return }
    if (weightKg.trim() && !(Number(weightKg) > 0 && Number(weightKg) < 500)) {
      failSubmit(t('fix3.weightKg'), 'rx-weight'); return
    }
    if (!issuedAt || Number.isNaN(+new Date(issuedAt)) || issuedAt > todayISODate()) {
      failSubmit(t('pro3.doc.create.issuedDate'), 'rx-issued')
      return
    }
    if (!session?.doctorId) {
      failSubmit(t('pro3.doc.create.errorNoDoctorProfile'))
      return
    }

    setSubmitting(true)
    try {
      await api.post('/prescriptions', {
        patientId: resolvedPatientId,
        doctorName: session.name,
        issuedAt: issuedAt || todayISODate(),
        notes: [
          `${t('fix3.diagnosis')}: ${diagnosis.trim()}`,
          `${t('fix3.allergy')}: ${allergy.trim()}`,
          weightKg.trim() ? `${t('fix3.weightKg')}: ${weightKg.trim()}` : '',
          notes.trim(),
        ].filter(Boolean).join('\n'),
        routedPharmacyId: routeToClinic && routedPharmacyId !== 'none' ? routedPharmacyId : undefined,
        discountAmount: 0,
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
      try { localStorage.removeItem('swasth-rx-draft') } catch {}
      setDraftRestored(false)
      toast.success(t('pro3.doc.create.success'))
      setView('doc-prescriptions')
    } catch (e) {
      failSubmit(friendlyError(e))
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

  const namedItems = items.filter((it) => it.medicineName.trim())
  const formDirty = namedItems.length > 0 || Boolean(notes || diagnosis || allergy || weightKg || patientName)
  const checks = [
    Boolean(lookupUsed && patientId),
    namedItems.length > 0 && Boolean(allergy.trim()) && Boolean(diagnosis.trim()),
    namedItems.length > 0 && namedItems.every((it) => it.strength.trim() && it.dosage.trim() && it.frequency.trim()),
    namedItems.length > 0 && namedItems.every((it) => it.duration.trim()),
  ]
  const completeness = Math.round((checks.filter(Boolean).length / checks.length) * 100)
  const previewPaper = (
    <PrescriptionPaper
      doctorName={session?.name || t('pro3.doc.dash.doctorFallback')}
      doctorSub={t('v6.doc.create.paperSub')}
      patientName={patientName}
      dateLabel={issuedAt ? fmtDate(issuedAt + 'T00:00:00') : '—'}
      items={items}
      notes={notes || undefined}
      labels={{
        patient: t('pro3.doc.common.patientFallback'),
        date: t('v6.doc.rx.paperDate'),
        qty: t('pro3.doc.rx.qty'),
        notes: t('rx.notes'),
        signature: t('v6.doc.rx.signature'),
      }}
      emptyLine={t('v6.doc.create.paperEmpty')}
    />
  )

  return (
    <div className="space-y-4 pb-28 text-sw-ink min-[600px]:pb-4">
      {confirmDialog}
      <BackButton onClick={() => (formDirty ? setCancelConfirm(true) : setView('doc-prescriptions'))}>{t('common.back')}</BackButton>

      <PageHead
        eyebrow={t('pro3.doc.create.eyebrow')}
        title={t('pro3.doc.create.title')}
        accent={t('pro3.doc.create.accent')}
        sub={t('pro3.doc.create.sub')}
      />

      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-sheet border border-sw-hairline bg-sw-mint p-5 sm:p-6">
        <div className="flex items-center gap-4">
          <ProgressRing value={completeness} label={`${completeness}%`} sub={t('v6.doc.create.ready')} />
          <p className="max-w-[220px] text-base leading-relaxed text-sw-muted">
            {completeness === 100 ? t('v6.doc.create.readyFull') : t('v6.doc.create.readyHint')}
          </p>
        </div>
        <div className="min-w-[240px] flex-1">
          <Timeline
            steps={[
              { label: t('v6.doc.create.stepPatient'), sub: patientName || t('pro3.doc.create.notSelected'), state: checks[0] ? 'done' : 'current' },
              { label: t('v6.doc.create.stepMedicines'), sub: t('v6.doc.create.stepMedicinesSub', { n: namedItems.length }), state: checks[1] && checks[2] ? 'done' : checks[0] ? 'current' : 'todo' },
              { label: t('v6.doc.create.stepIssue'), sub: t('v6.doc.create.stepIssueSub'), state: completeness === 100 ? 'current' : 'todo' },
            ]}
          />
        </div>
      </section>

      {draftRestored ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-sw-mint px-4 py-3">
          <p className="text-base font-semibold text-sw-forest">{t('pharmv8.draftRestored')}</p>
          <button type="button" onClick={clearDraft} className="inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage">{t('pharmv8.clearDraft')}</button>
        </div>
      ) : null}

      {/* Safety notice */}
      <div
        className="flex items-start gap-3 rounded-card border border-destructive/40 bg-destructive/10 p-5 sm:p-6"
        role="note"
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

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-4">
      {/* Patient card */}
      <section className={cardClass}>
        <div className="mb-4">
          <h2 className="flex items-center gap-2 text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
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
                <p className="rounded-card border border-dashed border-sw-olive/60 bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-muted">
                  {t('pro3.doc.create.noKnownPatients')}
                </p>
              ) : (
                <Select value={lookupUsed ? patientId : ''} onValueChange={onPatientSelect}>
                  <SelectTrigger id="patient-select" className={selectTriggerClass}>
                    <SelectValue placeholder={t('pro3.doc.create.selectPatientPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent className="max-h-72 rounded-card border-sw-hairline">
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
                onChange={(e) => { setSubmitError(null); onPatientNameChange(e.target.value) }}
                placeholder={t('pro3.doc.create.patientNamePlaceholder')}
                aria-label={t('pro3.doc.create.patientName')}
                required
                autoComplete="off"
              />
              <p className="text-base leading-relaxed">
                {lookupUsed && patientId ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sw-forest">
                    <CheckCircle2 className="size-4 shrink-0" aria-hidden />
                    {t('pro3.doc.create.linkedPatient')}
                  </span>
                ) : (
                  <span className="font-medium text-sw-muted">
                    {t('pro3.doc.create.notSelected')}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* New patient: link by patient OTP consent (no phone search) */}
          <div className="rounded-card border border-dashed border-sw-olive/60 bg-sw-sage px-4 py-4">
            <p className="text-base font-bold text-sw-forest">{t('pro3.doc.create.linkTitle')}</p>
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
              {linkStep === 'otp' ? (
                <Button type="button" variant="outline" className="min-h-12 w-full px-5 min-[600px]:w-auto" disabled={linkBusy} onClick={requestLinkOtp}>
                  {t('pro3.doc.create.linkSendOtp')}
                </Button>
              ) : null}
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
                required
              />
            </div>
            <div className="space-y-2 rounded-card bg-sw-mint p-4">
              <Label htmlFor="rx-notes">{t('rx.notes')}</Label>
              <Textarea
                id="rx-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pro3.doc.create.notesPlaceholder')}
                rows={2}
                className="rounded-card border border-input bg-sw-card px-5 shadow-none placeholder:text-sw-muted focus-visible:border-sw-forest focus-visible:ring-sw-olive/40"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="rx-diagnosis">{t('fix3.diagnosis')} <span className="text-destructive">*</span></Label>
              <Input id="rx-diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rx-allergy">{t('fix3.allergy')} <span className="text-destructive">*</span></Label>
              <Input id="rx-allergy" value={allergy} onChange={(e) => setAllergy(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rx-weight">{t('fix3.weightKg')}</Label>
              <Input id="rx-weight" type="number" min={0} step="0.1" inputMode="decimal" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </div>
          </div>
        </div>
      </section>

      {clinics.length > 0 ? (
        <section className={cardClass}>
          <div className="space-y-2">
            <Label htmlFor="rx-route-pharmacy">{t('pro3.doc.clinic.existingPharmacies')}</Label>
            <Select
              value={routeToClinic ? routedPharmacyId : 'none'}
              onValueChange={(v) => { setRoutedPharmacyId(v); setRouteToClinic(v !== 'none') }}
            >
              <SelectTrigger id="rx-route-pharmacy" className={selectTriggerClass}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-card border-sw-hairline">
                <SelectItem value="none" className="min-h-12 text-base">—</SelectItem>
                {clinics.map((c: any) => (
                  <SelectItem key={c.id} value={c.id} className="min-h-12 text-base">{c.name || c.id}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>
      ) : null}

      {/* Items card */}
      <section className={cardClass}>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
              <Pill className="size-6 text-sw-olive" aria-hidden />
              {t('rx.items')} <span className="text-destructive">*</span>
            </h2>
            <p className="mt-1 text-base leading-relaxed text-sw-muted">
              {t('pro3.doc.create.itemsCaption')}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {medSearchError ? (
            <p role="alert" className="mb-3 text-base font-semibold text-destructive">{t('common.error')}</p>
          ) : null}
          <datalist id="med-catalog">
            {medicines.map((m) => (
              <option key={m.id} value={m.name}>
                {m.genericName ? `${m.genericName} • ${m.manufacturer || ''}` : (m.manufacturer || '')}
              </option>
            ))}
          </datalist>

          {items.map((it, i) => (
            <div key={i} className="space-y-4 rounded-card border border-sw-hairline bg-sw-card p-4 sm:p-5">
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
                  <span className="rounded-full border border-sw-hairline bg-sw-card px-3 py-1 text-sm font-bold tabular-nums text-sw-forest">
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
                  onChange={(e) => { setSubmitError(null); setMedQuery(e.target.value); handleItemChange(i, 'medicineName', e.target.value) }}
                  placeholder={t('pro3.doc.create.medicinePlaceholder')}
                  aria-label={t('pro3.doc.create.itemMedicineLabel', { n: i + 1 })}
                  required
                  autoComplete="off"
                />
              </div>

              {/* Dose chips — Morning / Afternoon / Night / After food / days */}
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-base font-bold text-sw-forest">{t('pro3.doc.rx.frequency')}</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t('pro3.doc.rx.frequency')}>
                  {([
                    ['morning', t('pro3.doc.create.chipMorning'), Sunrise],
                    ['afternoon', t('pro3.doc.create.chipAfternoon'), Sun],
                    ['night', t('pro3.doc.create.chipNight'), Moon],
                    ['afterFood', t('pro3.doc.create.chipAfterFood'), UtensilsCrossed],
                  ] as const).map(([key, label, ChipIcon]) => {
                    const on = chipsFor(i)[key]
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleDoseChip(i, key)}
                        className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 text-base font-bold transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.98] ${focusRing} ${on ? 'border-sw-forest bg-sw-forest text-sw-cream shadow-[0_10px_24px_-12px_rgb(11_61_42/0.6)]' : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'}`}
                      >
                        <ChipIcon className={`size-5 ${on ? 'text-sw-lime' : 'text-sw-olive'}`} aria-hidden />
                        {label}
                        {on ? <CheckCircle2 className="size-4 text-sw-lime" aria-hidden /> : null}
                      </button>
                    )
                  })}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-base font-bold text-sw-forest">{t('pro3.doc.rx.duration')}</p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label={t('pro3.doc.rx.duration')}>
                  {[3, 5, 7, 30].map((n) => {
                    const on = it.duration === t('pro3.doc.create.chipDays', { n })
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
                  <Label htmlFor={`med-strength-${i}`}>{t('pro3.doc.create.strength')} <span className="text-destructive">*</span></Label>
                  <Input
                    id={`med-strength-${i}`}
                    value={it.strength}
                    onChange={(e) => handleItemChange(i, 'strength', e.target.value)}
                    placeholder={t('pro3.doc.create.strengthPlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-dosage-${i}`}>{t('pro3.doc.rx.dosage')} <span className="text-destructive">*</span></Label>
                  <Input
                    id={`med-dosage-${i}`}
                    value={it.dosage}
                    onChange={(e) => handleItemChange(i, 'dosage', e.target.value)}
                    placeholder={t('pro3.doc.create.dosagePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-freq-${i}`}>{t('pro3.doc.rx.frequency')} <span className="text-destructive">*</span></Label>
                  <Select
                    value={it.frequency}
                    onValueChange={(v) => {
                      handleItemChange(i, 'frequency', v)
                      setDoseChips((p) => ({ ...p, [i]: { morning: false, afternoon: false, night: false, afterFood: chipsFor(i).afterFood } }))
                    }}
                  >
                    <SelectTrigger id={`med-freq-${i}`} className={selectTriggerClass}>
                      <SelectValue placeholder={t('pro3.doc.create.frequencyPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent className="rounded-card border-sw-hairline">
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
                  <Label htmlFor={`med-duration-${i}`}>{t('pro3.doc.rx.duration')} <span className="text-destructive">*</span></Label>
                  <Input
                    id={`med-duration-${i}`}
                    value={it.duration}
                    onChange={(e) => handleItemChange(i, 'duration', e.target.value)}
                    placeholder={t('pro3.doc.create.durationPlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`med-qty-${i}`}>{t('pro3.doc.create.quantity')}</Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={t('v6.doc.create.qtyMinus')}
                      onClick={() => handleItemChange(i, 'quantity', Math.max(1, it.quantity - 1))}
                      className={`flex size-12 shrink-0 items-center justify-center rounded-full border border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage motion-safe:active:scale-[0.96] ${focusRing}`}
                    >
                      <Minus className="size-5" aria-hidden />
                    </button>
                    <Input
                      id={`med-qty-${i}`}
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => handleItemChange(i, 'quantity', Math.min(999, Math.max(1, parseInt(e.target.value) || 1)))}
                      placeholder="10"
                      className="text-center tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label={t('v6.doc.create.qtyPlus')}
                      onClick={() => handleItemChange(i, 'quantity', Math.min(999, it.quantity + 1))}
                      className={`flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-cream hover:bg-sw-forest-deep motion-safe:active:scale-[0.96] ${focusRing}`}
                    >
                      <Plus className="size-5" aria-hidden />
                    </button>
                  </div>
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
            <EmptyArt
              kind="pill"
              title={t('pro3.doc.create.noItems')}
              action={
                <button type="button" onClick={handleAddItem} className={pillButtonClass}>
                  <PlusCircle className="size-5" aria-hidden />
                  {t('pro3.doc.create.addItem')}
                </button>
              }
            />
          )}
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleAddItem}
              className={`flex min-h-14 w-full items-center justify-center gap-2 rounded-card border-2 border-dashed border-sw-olive/50 bg-sw-sage/60 px-5 text-base font-bold text-sw-forest transition-[background-color,transform] hover:bg-sw-mint motion-safe:active:scale-[0.99] ${focusRing}`}
            >
              <PlusCircle className="size-5 text-sw-olive" aria-hidden />
              {t('pro3.doc.create.addItem')}
            </button>
          )}
        </div>
      </section>

      </div>
      <aside className="min-w-0 xl:sticky xl:top-4">
        <p className="mb-3 flex items-center gap-2 text-sm font-bold text-sw-olive">
          ✦ {t('v6.doc.create.patientSeesTitle')}
        </p>
        <div className="hidden xl:block">{previewPaper}</div>
        <details className="group xl:hidden">
          <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage ${focusRing}`}>
            {t('v6.doc.create.patientSeesTitle')}
            <span aria-hidden className="flex size-10 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform motion-safe:group-open:rotate-45">
              <Plus className="size-5" />
            </span>
          </summary>
          <div className="mt-3">{previewPaper}</div>
        </details>
        <p className="mt-3 text-base leading-relaxed text-sw-muted">{t('v6.doc.create.paperHint')}</p>
      </aside>
      </div>

      {submitError ? (
        <p role="alert" className="flex items-start gap-3 rounded-card border border-destructive/40 bg-destructive/10 px-5 py-4 text-base font-semibold leading-relaxed text-destructive">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
          {submitError}
        </p>
      ) : null}

      {/* Action footer */}
      <div className="sticky bottom-[calc(var(--sw-bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-10 ms-14 min-[600px]:ms-0 flex flex-col-reverse gap-3 rounded-card border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] sm:flex-row sm:justify-end min-[600px]:bottom-4">
        <Button
          variant="outline"
          size="sm"
          className="min-h-14 px-6"
          onClick={() => (formDirty ? setCancelConfirm(true) : setView('doc-prescriptions'))}
          disabled={submitting}
        >
          {t('common.cancel')}
        </Button>
        <ArrowButton
          onClick={handleSubmit}
          disabled={submitting}
          aria-label={t('pro3.doc.create.issue')}
          className="min-h-14 flex-1 justify-between ps-6 text-base font-bold sm:flex-none"
        >
          {submitting ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
          {t('pro3.doc.create.issue')}
        </ArrowButton>
      </div>

      <AlertDialog open={cancelConfirm} onOpenChange={setCancelConfirm}>
        <AlertDialogContent className="ph-sec ph-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('fix3.discardDraftTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('fix3.discardDraftBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-12 rounded-full px-5 text-base">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction className="min-h-12 rounded-full px-5 text-base" onClick={() => { clearDraft(); setView('doc-prescriptions') }}>
              {t('fix3.discardDraft')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Helper note */}
      <p className="flex items-start gap-3 rounded-card bg-sw-sage px-5 py-4 text-base leading-relaxed text-sw-ink">
        <Info className="mt-0.5 size-5 shrink-0 text-sw-olive" aria-hidden />
        <span>
          <span className="font-semibold text-sw-forest">
            {t('pro3.doc.create.auditLabel')}{' '}
          </span>
          {t('pro3.doc.create.auditBefore')}{' '}
          <Sticker tone="cream" className="align-middle">{t('pro3.doc.rx.detailTitle')}</Sticker>{' '}
          {t('pro3.doc.create.auditMiddle')}{' '}
          <Sticker tone="cream" className="align-middle">{t('rx.status.VERIFIED')}</Sticker>{' '}
          {t('pro3.doc.create.auditAfter')}
        </span>
      </p>
    </div>
  )
}
