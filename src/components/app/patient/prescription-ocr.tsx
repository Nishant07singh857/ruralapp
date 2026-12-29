'use client'

import * as React from 'react'
import Image from 'next/image'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  ScanText,
  Upload,
  Plus,
  X,
  Loader2,
  ArrowLeft,
  FileImage,
  AlertTriangle,
  ScanLine,
  Pill,
  Save,
} from 'lucide-react'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'

import { toast } from 'sonner'
import { EmptyArt, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'

interface OcrItem {
  medicineName: string
  strength: string | null
  dosage: string | null
  frequency: string | null
  duration: string | null
  quantity: number | null
  instructions: string | null
}

interface OcrExtracted {
  doctorName: string | null
  doctorRegNumber: string | null
  doctorQualifications: string | null
  patientName: string | null
  patientAge: string | null
  patientWeight: string | null
  issuedAt: string | null
  diagnosis: string | null
  notes: string | null
  medicines: OcrItem[]
}

function emptyExtracted(): OcrExtracted {
  return {
    doctorName: '', doctorRegNumber: '', doctorQualifications: '',
    patientName: '', patientAge: '', patientWeight: '',
    issuedAt: '', diagnosis: '', notes: '', medicines: [{ medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }],
  }
}

export function PrescriptionOcrView() {
  const t = useT()
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const [file, setFile] = React.useState<File | null>(null)
  const [preview, setPreview] = React.useState<string | null>(null)
  const [uploadedUrl, setUploadedUrl] = React.useState<string | null>(null)
  const [extracting, setExtracting] = React.useState(false)
  const [extracted, setExtracted] = React.useState<OcrExtracted | null>(null)
  const [rawText, setRawText] = React.useState('')
  const [warning, setWarning] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [dragOver, setDragOver] = React.useState(false)

  const reset = () => {
    setFile(null)
    setPreview(null)
    setUploadedUrl(null)
    setExtracted(null)
    setRawText('')
    setWarning(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleFile = (f: File) => {
    if (!f.type.startsWith('image/') && f.type !== 'application/pdf') {
      toast.error(t('pat.ocrUploadImage'))
      return
    }
    if (f.size > 10 * 1024 * 1024) {
      toast.error(t('pat.fileTooLarge'))
      return
    }
    setFile(f)
    setExtracted(null)
    setRawText('')
    setWarning(null)
    setUploadedUrl(null)
    if (f.type.startsWith('image/')) {
      const reader = new FileReader()
      reader.onload = () => setPreview(reader.result as string)
      reader.readAsDataURL(f)
    } else {
      setPreview(null)
    }
  }

  const onPickFile = () => fileInputRef.current?.click()

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (f) handleFile(f)
  }

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) handleFile(f)
  }

  const extract = async () => {
    if (!file) {
      toast.error(t('pat.selectImageFirst'))
      return
    }
    if (!guard.tryStart('setExtracting')) return
    setExtracting(true)
    setExtracted(null)
    setRawText('')
    setWarning(null)
    try {
      // Step 1: persist the file to Supabase Storage (so we don't lose it)
      let persistedUrl = uploadedUrl
      if (!persistedUrl) {
        const form = new FormData()
        form.append('file', file)
        form.append('bucket', 'prescriptions')
        const upRes = await fetch('/api/v1/uploads/prescription', {
          method: 'POST',
          body: form,
          credentials: 'same-origin',
        })
        const upJson = await upRes.json().catch(() => ({} as any))
        if (!upRes.ok || !upJson?.success) {
          throw new Error(t('pat.ocrPersistFailed'))
        }
        persistedUrl = upJson.data?.url as string
        if (!persistedUrl) throw new Error(t('pat.ocrPersistFailed'))
        setUploadedUrl(persistedUrl)
      }

      // Step 2: send the file to OCR API
      const form = new FormData()
      form.append('file', file)
      // Direct fetch — api-client forces JSON content-type, we need multipart
      const res = await fetch('/api/v1/ai/prescription-ocr', {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      })
      const text = await res.text()
      let json: any
      try { json = JSON.parse(text) } catch { throw new Error(t('pat.ocrInvalid')) }
      if (!res.ok || !json.success) {
        throw new Error(t('pat.ocrRequestFailed'))
      }
      const data = json.data as { extracted: OcrExtracted; rawText: string; warning?: string; error?: string }
      if (data.error) toast.message(t('pat.ocrPartial'))
      const ex = data.extracted || emptyExtracted()
      // Normalize partial OCR rows so editing/saving never crashes on
      // missing fields from the model.
      ex.medicines = (Array.isArray(ex.medicines) ? ex.medicines : [])
        .filter(Boolean)
        .map((m: any) => ({
          medicineName: m.medicineName || '',
          strength: m.strength || '',
          dosage: m.dosage || '',
          frequency: m.frequency || '',
          duration: m.duration || '',
          quantity: Number.isFinite(Number(m.quantity)) && Number(m.quantity) > 0 ? Number(m.quantity) : 1,
          instructions: m.instructions || '',
        }))
      if (ex.medicines.length === 0) {
        ex.medicines = [{ medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }]
      }
      setExtracted(ex)
      setRawText(data.rawText || '')
      setWarning(data.warning || null)
      if (data.extracted && data.extracted.medicines?.length === 0 && !data.extracted.doctorName) {
        toast.message(t('pat.ocrLittle'))
      } else {
        toast.success(t('pat.extractionComplete'))
      }
    } catch (e) {
      toast.error(friendlyError(e, t('pat.ocrFailed')))
    } finally {
      guard.end('setExtracting'); setExtracting(false)
    }
  }

  const updateField = (field: keyof OcrExtracted, value: string) =>
    setExtracted((p) => (p ? { ...p, [field]: value } : p))

  const updateItem = (i: number, field: keyof OcrItem, value: any) =>
    setExtracted((p) => {
      if (!p) return p
      const items = [...p.medicines]
      items[i] = { ...items[i], [field]: value }
      return { ...p, medicines: items }
    })

  const addItem = () =>
    setExtracted((p) => (p ? { ...p, medicines: [...p.medicines, { medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }] } : p))

  const removeItem = (i: number) =>
    setExtracted((p) => {
      if (!p) return p
      const items = p.medicines.filter((_, idx) => idx !== i)
      return { ...p, medicines: items.length ? items : [{ medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }] }
    })

  const save = async () => {
    if (!extracted) return
    const validItems = (extracted.medicines || []).filter((m) => (m.medicineName || '').trim())
    if (!extracted.doctorName?.trim()) { toast.error(t('pat.rxDoctorRequired')); return }
    if (extracted.issuedAt && extracted.issuedAt.slice(0, 10) > new Date().toISOString().slice(0, 10)) {
      toast.error(t('pat.rxDateFuture')); return
    }
    const age = Number(extracted.patientAge)
    if (extracted.patientAge && (!Number.isFinite(age) || age < 0 || age > 120)) {
      toast.error(t('pat.ageRange')); return
    }
    const weight = Number(extracted.patientWeight)
    if (extracted.patientWeight && (!Number.isFinite(weight) || weight < 1 || weight > 500)) {
      toast.error(t('pat.weightRange')); return
    }
    if (validItems.some((m) => m.quantity != null && (!Number.isFinite(m.quantity) || m.quantity < 1 || m.quantity > 1000))) {
      toast.error(t('pat.rxQtyRange')); return
    }
    if (validItems.length === 0) {
      toast.error(t('pat.addMedicineBeforeSaving'))
      return
    }
    if (!guard.tryStart('setSaving')) return
    setSaving(true)
    try {
      // Save via the existing prescriptions API — use the persisted Supabase URL if available
      await api.post('/prescriptions', {
        doctorName: extracted.doctorName || undefined,
        notes: [extracted.diagnosis, extracted.notes].filter(Boolean).join('\n\n') || undefined,
        // Only the signed storage URL is persisted; the local data-URL
        // preview must never be stored as documentUrl (server rejects it).
        documentUrl: uploadedUrl || undefined,
        issuedAt: extracted.issuedAt || undefined,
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
      toast.success(t('ai.ocr.created'))
      setView('prescriptions')
    } catch (e) {
      toast.error(friendlyError(e, t('pat.saveRxFailed')))
    } finally {
      guard.end('setSaving'); setSaving(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <BackButton onClick={() => setView('prescriptions')}>{t('common.back')}</BackButton>
      <div>
        <Eyebrow>{t('pat2.rx.eyebrow')}</Eyebrow>
        <h1 className="mt-2 flex items-center gap-3 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
          <ScanText className="h-9 w-9 shrink-0 text-sw-olive" aria-hidden />
          {t('ai.ocr.title')}
        </h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">{t('ai.ocr.subtitle')}</p>
      </div>

      {/* Dropzone */}
      <Card variant="mint" className="p-focal-mint border-0 shadow-none">
        <CardContent className="space-y-4 p-5 sm:p-6">
          <div
            role="button"
            tabIndex={0}
            onClick={onPickFile}
            onKeyDown={(e) => { if (e.key === ' ') e.preventDefault(); if (e.key === 'Enter' || e.key === ' ') onPickFile() }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            aria-label={t('ai.ocr.dropzone')}
            className={`cursor-pointer rounded-card border-2 border-dashed focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 bg-sw-card p-8 text-center transition-[color,background-color,border-color,transform] sm:p-12 ${
              dragOver ? 'border-sw-forest bg-sw-sage' : 'border-sw-olive/60 hover:border-sw-forest hover:bg-sw-sage'
            } motion-safe:active:scale-[0.99]`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={onInputChange}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3 text-sw-muted">
              {preview ? (
                <span className="block aspect-[5/4] max-h-72 w-full max-w-xs overflow-hidden rounded-card border border-sw-hairline">
                  <Image src={preview} alt={t('pat2.rx.previewAlt')} width={320} height={256} sizes="(max-width: 640px) 100vw, 320px" className="h-full w-full object-contain" unoptimized />
                </span>
              ) : (
                <div className="flex size-20 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                  <Upload className="h-10 w-10" aria-hidden />
                </div>
              )}
              <div className="max-w-prose text-lg font-semibold leading-snug text-sw-forest">
                {file ? t('ai.ocr.fileSelected', { name: file.name }) : t('ai.ocr.dropzone')}
              </div>
              <div className="text-base">{t('ai.ocr.dropzoneHint')}</div>
              {uploadedUrl && (
                <a
                  href={uploadedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-12 items-center text-base font-bold text-sw-olive underline underline-offset-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  {t('pat2.rx.fileSaved')} ↗
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <ArrowButton onClick={extract} aria-busy={extracting || undefined} disabled={!file || extracting}>
              <span className="inline-flex items-center gap-2">
                {extracting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ScanLine className="h-5 w-5" aria-hidden />}
                {extracting ? t('ai.ocr.extracting') : t('ai.ocr.extract')}
              </span>
            </ArrowButton>
            {file && (
              <Button variant="outline" onClick={reset} disabled={extracting}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Disclaimer */}
      <Alert className="rounded-card border-transparent bg-sw-mint text-sw-forest">
        <AlertTriangle className="h-6 w-6" aria-hidden />
        <AlertTitle className="text-base font-semibold">{t('ai.disclaimer')}</AlertTitle>
        <AlertDescription className="text-base leading-relaxed">{t('ai.ocr.disclaimer')}</AlertDescription>
      </Alert>

      {/* Extracted data review */}
      {extracting && !extracted && (
        <div className="flex items-center justify-center gap-3 rounded-card border border-sw-hairline bg-sw-card py-12 text-sw-muted" role="status" aria-live="polite">
          <Loader2 className="h-8 w-8 animate-spin text-sw-olive" aria-hidden />
          <p className="text-base">{t('ai.ocr.extracting')}</p>
        </div>
      )}

      {extracted && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">
                <FileImage className="h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
                {t('ai.ocr.reviewTitle')}
              </h2>
              <p className="mt-1 text-base text-sw-muted">{t('ai.ocr.reviewHint')}</p>
            </div>
            {warning && (
              <span className="rounded-full bg-sw-mint px-4 py-2 text-base font-medium text-sw-forest">
                {warning}
              </span>
            )}
          </div>

          {/* Doctor + patient */}
          <Card>
            <CardContent className="space-y-4 p-5 sm:p-6">
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="ocr-doc">{t('ai.ocr.doctorName')}</Label>
                  <Input id="ocr-doc" value={extracted.doctorName || ''} onChange={(e) => updateField('doctorName', e.target.value)} placeholder={t('pat2.rx.doctorPlaceholder')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-reg">{t('ai.ocr.regNumber')}</Label>
                  <Input id="ocr-reg" value={extracted.doctorRegNumber || ''} onChange={(e) => updateField('doctorRegNumber', e.target.value)} placeholder={t('pat2.rx.regNumberPlaceholder')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-qual">{t('ai.ocr.qualifications')}</Label>
                  <Input id="ocr-qual" value={extracted.doctorQualifications || ''} onChange={(e) => updateField('doctorQualifications', e.target.value)} placeholder={t('pat2.rx.qualificationsPlaceholder')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-pname">{t('ai.ocr.patientName')}</Label>
                  <Input id="ocr-pname" value={extracted.patientName || ''} onChange={(e) => updateField('patientName', e.target.value)} placeholder={t('pat.patientName')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-page">{t('ai.ocr.patientAge')}</Label>
                  <Input id="ocr-page" type="number" min={0} max={120} inputMode="numeric" value={extracted.patientAge || ''} onChange={(e) => updateField('patientAge', e.target.value)} placeholder={t('pat2.rx.agePlaceholder')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-pwt">{t('ai.ocr.patientWeight')}</Label>
                  <Input id="ocr-pwt" type="number" min={1} max={500} inputMode="decimal" value={extracted.patientWeight || ''} onChange={(e) => updateField('patientWeight', e.target.value)} placeholder={t('pat2.rx.weightPlaceholder')} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="ocr-issued">{t('ai.ocr.issuedAt')}</Label>
                  <Input id="ocr-issued" type="date" max={new Date().toISOString().slice(0, 10)} value={extracted.issuedAt?.slice(0, 10) || ''} onChange={(e) => updateField('issuedAt', e.target.value)} />
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="ocr-dx">{t('ai.ocr.diagnosis')}</Label>
                  <Input id="ocr-dx" value={extracted.diagnosis || ''} onChange={(e) => updateField('diagnosis', e.target.value)} placeholder={t('pat2.rx.diagnosisPlaceholder')} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ocr-notes">{t('ai.ocr.notes')}</Label>
                <Textarea id="ocr-notes" rows={2} className="rounded-card text-base" value={extracted.notes || ''} onChange={(e) => updateField('notes', e.target.value)} placeholder={t('pat2.rx.ocrNotesPlaceholder')} />
              </div>
            </CardContent>
          </Card>

          {/* Medicines */}
          <Card>
            <CardContent className="space-y-4 p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-lg font-semibold text-sw-forest">
                  <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
                  {t('ai.ocr.medicines')}
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addItem}>
                  <Plus className="h-5 w-5" aria-hidden /> {t('ai.ocr.addItem')}
                </Button>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-3 max-h-[40vh] overflow-y-auto pe-1">
                {extracted.medicines.map((it, i) => (
                  <div key={i} className="relative space-y-3 rounded-card bg-sw-sage p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-base font-semibold text-sw-forest">#{i + 1}</span>
                      <Button type="button" size="icon" variant="ghost" className="min-h-12 min-w-12" onClick={() => removeItem(i)} aria-label={t('ai.ocr.removeItem')}>
                        <X className="h-5 w-5" aria-hidden />
                      </Button>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor={`ocr-m-${i}-medicineName`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.medicineName')}</Label>
                      <Input id={`ocr-m-${i}-medicineName`} placeholder={t('ai.ocr.medicineName')} aria-label={t('ai.ocr.medicineName')} value={it.medicineName} onChange={(e) => updateItem(i, 'medicineName', e.target.value)} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-strength`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.strength')}</Label>
                        <Input id={`ocr-m-${i}-strength`} placeholder={t('ai.ocr.strength')} aria-label={t('ai.ocr.strength')} value={it.strength || ''} onChange={(e) => updateItem(i, 'strength', e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-dosage`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.dosage')}</Label>
                        <Input id={`ocr-m-${i}-dosage`} placeholder={t('ai.ocr.dosage')} aria-label={t('ai.ocr.dosage')} value={it.dosage || ''} onChange={(e) => updateItem(i, 'dosage', e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-frequency`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.frequency')}</Label>
                        <Input id={`ocr-m-${i}-frequency`} placeholder={t('ai.ocr.frequency')} aria-label={t('ai.ocr.frequency')} value={it.frequency || ''} onChange={(e) => updateItem(i, 'frequency', e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-duration`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.duration')}</Label>
                        <Input id={`ocr-m-${i}-duration`} placeholder={t('ai.ocr.duration')} aria-label={t('ai.ocr.duration')} value={it.duration || ''} onChange={(e) => updateItem(i, 'duration', e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-quantity`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.quantity')}</Label>
                        <Input id={`ocr-m-${i}-quantity`} type="number" min={1} placeholder={t('ai.ocr.quantity')} aria-label={t('ai.ocr.quantity')} value={it.quantity ?? 1} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`ocr-m-${i}-instructions`} className="text-sm font-semibold text-sw-forest">{t('ai.ocr.instructions')}</Label>
                        <Input id={`ocr-m-${i}-instructions`} placeholder={t('ai.ocr.instructions')} aria-label={t('ai.ocr.instructions')} value={it.instructions || ''} onChange={(e) => updateItem(i, 'instructions', e.target.value)} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-card border border-sw-hairline md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[28%]">{t('ai.ocr.medicineName')}</TableHead>
                      <TableHead>{t('ai.ocr.strength')}</TableHead>
                      <TableHead>{t('ai.ocr.dosage')}</TableHead>
                      <TableHead>{t('ai.ocr.frequency')}</TableHead>
                      <TableHead>{t('ai.ocr.duration')}</TableHead>
                      <TableHead className="w-16">{t('ai.ocr.quantity')}</TableHead>
                      <TableHead>{t('ai.ocr.instructions')}</TableHead>
                      <TableHead className="w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {extracted.medicines.map((it, i) => (
                      <TableRow key={i}>
                        <TableCell>
                          <Input value={it.medicineName} onChange={(e) => updateItem(i, 'medicineName', e.target.value)} placeholder={t('pat.medicineName')} aria-label={t('pat.medicineName')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.strength || ''} onChange={(e) => updateItem(i, 'strength', e.target.value)} placeholder="500mg" aria-label={t('pat2.rx.strength')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.dosage || ''} onChange={(e) => updateItem(i, 'dosage', e.target.value)} placeholder="1 tab" aria-label={t('pat.dosage')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.frequency || ''} onChange={(e) => updateItem(i, 'frequency', e.target.value)} placeholder="BD" aria-label={t('pat2.rx.frequency')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.duration || ''} onChange={(e) => updateItem(i, 'duration', e.target.value)} placeholder="5 days" aria-label={t('pat.duration')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Input type="number" min={1} value={it.quantity ?? 1} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)} aria-label={t('req.quantity')} className="min-h-12 w-20" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.instructions || ''} onChange={(e) => updateItem(i, 'instructions', e.target.value)} placeholder={t('pat.afterFood')} aria-label={t('pat.afterFood')} className="min-h-12" />
                        </TableCell>
                        <TableCell>
                          <Button type="button" size="icon" variant="ghost" className="min-h-12 min-w-12" onClick={() => removeItem(i)} aria-label={t('ai.ocr.removeItem')}>
                            <X className="h-5 w-5" aria-hidden />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-sw-hairline pt-4">
                <Button variant="ghost" onClick={() => setView('prescriptions')} disabled={saving}>{t('common.cancel')}</Button>
                <ArrowButton onClick={save} aria-busy={saving || undefined} disabled={saving}>
                  <span className="inline-flex items-center gap-2">
                    {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Save className="h-5 w-5" aria-hidden />}
                    {saving ? t('ai.ocr.creating') : t('ai.ocr.createRx')}
                  </span>
                </ArrowButton>
              </div>
            </CardContent>
          </Card>

          {/* Raw OCR text (collapsed-style) */}
          {rawText && (
            <Card>
              <CardContent className="space-y-2 p-5 sm:p-6">
                <div className="text-base font-semibold text-sw-forest">{t('pat.rawOcr')}</div>
                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-card bg-sw-sage p-4 text-sm">{rawText}</pre>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {!extracted && !extracting && !file && (
        <EmptyArt kind="doc"
         
          title={t('ai.ocr.title')}
          sub={t('ai.ocr.subtitle')}
        />
      )}
    </div>
  )
}

