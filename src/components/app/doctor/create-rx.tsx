'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Loader2, Save, PlusCircle, X, AlertTriangle, ShieldCheck, Pill, User, Calendar, FileText, Info, Store } from 'lucide-react'
import {
  LoadingState, ErrorState,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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

const FREQUENCY_HINTS: Record<string, string> = {
  OD: 'Once a day',
  BD: 'Twice a day',
  TDS: 'Three times a day',
  QID: 'Four times a day',
  HS: 'At bedtime',
  SOS: 'As needed',
  STAT: 'Immediately',
}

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

  const loadInit = React.useCallback(async () => {
    setInitLoading(true)
    setInitError(null)
    try {
            const [medsRes, rxRes, clinicRes] = await Promise.all([
        api.get<{ items: Medicine[] }>('/medicines?limit=200'),
        api.get<{ items: Prescription[] }>('/prescriptions'),
        api.get<{ clinics: any[] }>('/doctor/clinic')
      ])
      setMedicines(medsRes?.items || [])
      const myClinics = clinicRes?.clinics || []
      setClinics(myClinics)
      if (myClinics.length > 0) {
        setRouteToClinic(true)
        setRoutedPharmacyId(myClinics[0].id)
      }
      // Build unique patient list from existing prescriptions
      const map = new Map<string, string>()
      for (const p of rxRes?.items || []) {
        const pid = p.patient?.id
        const name = p.patient?.user?.name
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

  const handleSubmit = async () => {
    const validItems = items.filter((it) => it.medicineName.trim())
    if (validItems.length === 0) {
      toast.error('Please add at least one medicine to the prescription.')
      return
    }
    if (!patientName.trim()) {
      toast.error('Please select a patient from the list.')
      return
    }
    // Patient safety: a prescription may only be issued to an explicitly
    // selected existing patient whose record matches the name shown.
    // Never attribute a typed name to another patient's ID.
    const selectedPatient = knownPatients.find((p) => p.patientId === patientId)
    if (!lookupUsed || !patientId || !selectedPatient ||
        selectedPatient.name.trim().toLowerCase() !== patientName.trim().toLowerCase()) {
      toast.error('Please select an existing patient from the list — a prescription cannot be issued for a typed name alone. / Kripya list se patient chunein, sirf naam likhne se prescription nahi banega.')
      return
    }
    const resolvedPatientId = selectedPatient.patientId
    if (!session?.doctorId) {
      toast.error('Your account is not linked to a doctor profile.')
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
      toast.success('Prescription issued and auto-verified.')
      setView('doc-prescriptions')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (initLoading) return <LoadingState message="Loading medicines and patient listâ€¦" />
  if (initError) return <ErrorState message={initError} onRetry={loadInit} title="Could not load form data" />

  return (
    <div className="space-y-4 pb-4">
      <button
        onClick={() => setView('doc-prescriptions')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>

      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <PlusCircle className="h-5 w-5 text-primary" />
          {t('doc.createRx')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Issue a digital prescription. Doctor-issued prescriptions are auto-verified and recorded in the audit log.
        </p>
      </div>

      {/* Safety notice */}
      <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-3 text-destructive" role="alert">
        <ShieldCheck className="h-5 w-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-medium text-sm flex items-center gap-1">
            <AlertTriangle className="h-3.5 w-3.5" />
            Doctor-only action
          </div>
          <p className="text-xs leading-relaxed">
            AI never prescribes. This action is reserved for verified doctors only. Patient consent and your
            digital signature are recorded in the audit log. Double-check every medicine, dosage, and frequency before issuing.
          </p>
        </div>
      </div>

      {/* Patient card */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <User className="h-4 w-4 text-primary" />
            Patient
          </CardTitle>
          <CardDescription className="text-xs">
            Select an existing patient from your prescription history. A prescription can only be issued to a selected patient — typing a name alone is not enough, and new patients cannot be added here yet.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="patient-select">
                Select known patient
              </Label>
              {knownPatients.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">
                  No existing patients found in your prescription history. A prescription can only be issued to a selected existing patient, so it cannot be created here until the patient is registered and appears in this list.
                </div>
              ) : (
                <Select value={lookupUsed ? patientId : ''} onValueChange={onPatientSelect}>
                  <SelectTrigger id="patient-select">
                    <SelectValue placeholder="Choose from previous patientsâ€¦" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {knownPatients.map((p) => (
                      <SelectItem key={p.patientId} value={p.patientId}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="patient-name">
                Patient name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="patient-name"
                value={patientName}
                onChange={(e) => onPatientNameChange(e.target.value)}
                placeholder="e.g. Rahul Sharma"
                aria-label="Patient name"
              />
              <p className="text-[13px] text-muted-foreground">
                {lookupUsed && patientId
                  ? <span className="text-success">Linked to known patient record.</span>
                  : <span className="text-destructive">Not selected — select the patient from the list. Prescription sirf chune hue patient ke liye banega, sirf naam likhne se nahi.</span>}
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rx-issued">
                <Calendar className="h-3.5 w-3.5 inline mr-1" />
                Issued date <span className="text-destructive">*</span>
              </Label>
              <Input
                id="rx-issued"
                type="date"
                value={issuedAt}
                onChange={(e) => setIssuedAt(e.target.value)}
                max={todayISODate()}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rx-notes">{t('rx.notes')}</Label>
              <Textarea
                id="rx-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra context (allergies, conditions, diagnosis, etc.)"
                rows={2}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Items card */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Pill className="h-4 w-4 text-primary" />
              {t('rx.items')} <span className="text-destructive">*</span>
            </span>
            <Button type="button" size="sm" variant="outline" onClick={handleAddItem}>
              <PlusCircle className="h-3.5 w-3.5" /> Add item
            </Button>
          </CardTitle>
          <CardDescription className="text-xs">
            Add each medicine with strength, dosage, frequency, duration, and quantity. Medicine name suggestions come from the master catalog.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <datalist id="med-catalog">
            {medicines.map((m) => (
              <option key={m.id} value={m.name}>
                {m.genericName ? `${m.genericName} â€¢ ${m.manufacturer || ''}` : (m.manufacturer || '')}
              </option>
            ))}
          </datalist>

          {items.map((it, i) => (
            <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2.5 relative">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground inline-flex items-center gap-1">
                  <FileText className="h-3.5 w-3.5" />
                  Item {i + 1}
                </span>
                {items.length > 1 && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    onClick={() => handleRemoveItem(i)}
                    aria-label={`Remove item ${i + 1}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={`med-name-${i}`} className="text-[13px] text-muted-foreground">
                  Medicine name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id={`med-name-${i}`}
                  list="med-catalog"
                  value={it.medicineName}
                  onChange={(e) => handleItemChange(i, 'medicineName', e.target.value)}
                  placeholder="e.g. Crocin 500mg or Metformin"
                  aria-label={`Item ${i + 1} medicine name`}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`med-strength-${i}`} className="text-[13px] text-muted-foreground">Strength</Label>
                  <Input
                    id={`med-strength-${i}`}
                    value={it.strength}
                    onChange={(e) => handleItemChange(i, 'strength', e.target.value)}
                    placeholder="500mg"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`med-dosage-${i}`} className="text-[13px] text-muted-foreground">Dosage</Label>
                  <Input
                    id={`med-dosage-${i}`}
                    value={it.dosage}
                    onChange={(e) => handleItemChange(i, 'dosage', e.target.value)}
                    placeholder="1 tablet"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`med-freq-${i}`} className="text-[13px] text-muted-foreground">Frequency</Label>
                  <Select
                    value={it.frequency}
                    onValueChange={(v) => handleItemChange(i, 'frequency', v)}
                  >
                    <SelectTrigger id={`med-freq-${i}`} className="w-full">
                      <SelectValue placeholder="Selectâ€¦" />
                    </SelectTrigger>
                    <SelectContent>
                      {FREQUENCY_OPTIONS.map((f) => (
                        <SelectItem key={f} value={f}>
                          <span className="font-medium">{f}</span>
                          <span className="text-[13px] text-muted-foreground ml-2">{FREQUENCY_HINTS[f]}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`med-duration-${i}`} className="text-[13px] text-muted-foreground">Duration</Label>
                  <Input
                    id={`med-duration-${i}`}
                    value={it.duration}
                    onChange={(e) => handleItemChange(i, 'duration', e.target.value)}
                    placeholder="5 days"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`med-qty-${i}`} className="text-[13px] text-muted-foreground">Quantity</Label>
                  <Input
                    id={`med-qty-${i}`}
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) => handleItemChange(i, 'quantity', parseInt(e.target.value) || 1)}
                    placeholder="10"
                  />
                </div>
                <div className="space-y-1.5 col-span-2 sm:col-span-1">
                  <Label htmlFor={`med-instr-${i}`} className="text-[13px] text-muted-foreground">Instructions</Label>
                  <Input
                    id={`med-instr-${i}`}
                    value={it.instructions}
                    onChange={(e) => handleItemChange(i, 'instructions', e.target.value)}
                    placeholder="After food"
                  />
                </div>
              </div>
            </div>
          ))}

          {items.length === 0 && (
            <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground text-center">
              No items yet. Click &quot;Add item&quot; to begin.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Action footer */}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
        <Button
          variant="outline"
          onClick={() => setView('doc-prescriptions')}
          disabled={submitting}
        >
          {t('common.cancel')}
        </Button>
        <Button onClick={handleSubmit} disabled={submitting} aria-label="Issue prescription">
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Issue prescription
        </Button>
      </div>

      {/* Helper note */}
      <div className="rounded-md border border-border/60 bg-muted/30 p-3 flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-medium text-foreground">Audit log:</span> This action creates a{' '}
          <Badge variant="outline" className="text-[13px] bg-secondary text-success border-border">PRESCRIPTION_CREATED</Badge>{' '}
          entry and the prescription is auto-marked{' '}
          <Badge variant="outline" className="text-[13px] bg-secondary text-success border-border">VERIFIED</Badge>{' '}
          because it is digitally issued by you.
        </div>
      </div>
    </div>
  )
}




