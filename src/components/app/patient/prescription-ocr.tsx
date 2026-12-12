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
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  ScanText, Upload, Plus, X, Loader2, ArrowLeft, FileImage, AlertTriangle, Sparkles, Pill, Save,
} from 'lucide-react'
import { EmptyState } from '@/components/app/common/states'
import { toast } from 'sonner'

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
          throw new Error(upJson?.error?.message || t('pat.ocrPersistFailed'))
        }
        persistedUrl = upJson.data.url as string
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
        throw new Error(json?.error?.message || t('pat.ocrRequestFailed'))
      }
      const data = json.data as { extracted: OcrExtracted; rawText: string; warning?: string; error?: string }
      if (data.error) toast.error(data.error)
      const ex = data.extracted || emptyExtracted()
      if (!ex.medicines || ex.medicines.length === 0) {
        ex.medicines = [{ medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }]
      }
      setExtracted(ex)
      setRawText(data.rawText || '')
      setWarning(data.warning || null)
      if (data.extracted && data.extracted.medicines?.length === 0 && !data.extracted.doctorName) {
        toast.message('AI could not extract much. Please review and fill in manually.')
      } else {
        toast.success(t('pat.extractionComplete'))
      }
    } catch (e: any) {
      toast.error(e.message || t('pat.ocrFailed'))
    } finally {
      setExtracting(false)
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
    const validItems = extracted.medicines.filter((m) => m.medicineName.trim())
    if (validItems.length === 0) {
      toast.error(t('pat.addMedicineBeforeSaving'))
      return
    }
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
    } catch (e: any) {
      toast.error(e.message || t('pat.saveRxFailed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => setView('prescriptions')} aria-label={t('common.back')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <ScanText className="h-5 w-5 text-primary" />
            {t('ai.ocr.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('ai.ocr.subtitle')}</p>
        </div>
      </div>

      {/* Dropzone */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div
            role="button"
            tabIndex={0}
            onClick={onPickFile}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onPickFile()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            aria-label={t('ai.ocr.dropzone')}
            className={`rounded-lg border-2 border-dashed transition p-6 text-center cursor-pointer ${
              dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40 hover:bg-muted/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,application/pdf"
              onChange={onInputChange}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              {preview ? (
                <Image src={preview} alt="Preview" width={200} height={160} className="h-40 w-auto rounded-md border object-contain" unoptimized />
              ) : (
                <div className="h-12 w-12 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                  <Upload className="h-6 w-6" />
                </div>
              )}
              <div className="text-sm font-medium text-foreground">
                {file ? t('ai.ocr.fileSelected', { name: file.name }) : t('ai.ocr.dropzone')}
              </div>
              <div className="text-xs">{t('ai.ocr.dropzoneHint')}</div>
              {uploadedUrl && (
                <a
                  href={uploadedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-primary hover:underline"
                  onClick={(e) => e.stopPropagation()}
                >
                  File saved to storage ↗
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={extract} disabled={!file || extracting}>
              {extracting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {extracting ? t('ai.ocr.extracting') : t('ai.ocr.extract')}
            </Button>
            {file && (
              <Button variant="outline" onClick={reset} disabled={extracting}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Disclaimer */}
      <Alert className="border-border bg-secondary text-warning dark:bg-secondary dark:text-warning dark:border-border">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle className="text-sm font-semibold">{t('ai.disclaimer')}</AlertTitle>
        <AlertDescription className="text-xs">{t('ai.ocr.disclaimer')}</AlertDescription>
      </Alert>

      {/* Extracted data review */}
      {extracting && !extracted && (
        <div className="flex items-center justify-center py-10 text-muted-foreground gap-2" role="status" aria-live="polite">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <p className="text-sm">{t('ai.ocr.extracting')}</p>
        </div>
      )}

      {extracted && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2">
                <FileImage className="h-4 w-4 text-primary" />
                {t('ai.ocr.reviewTitle')}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">{t('ai.ocr.reviewHint')}</p>
            </div>
            {warning && (
              <span className="text-[13px] text-warning bg-secondary border border-border px-2 py-1 rounded">
                {warning}
              </span>
            )}
          </div>

          {/* Doctor + patient */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-doc">{t('ai.ocr.doctorName')}</Label>
                  <Input id="ocr-doc" value={extracted.doctorName || ''} onChange={(e) => updateField('doctorName', e.target.value)} placeholder="Dr. Anil Verma" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-reg">{t('ai.ocr.regNumber')}</Label>
                  <Input id="ocr-reg" value={extracted.doctorRegNumber || ''} onChange={(e) => updateField('doctorRegNumber', e.target.value)} placeholder="Reg. number" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-qual">{t('ai.ocr.qualifications')}</Label>
                  <Input id="ocr-qual" value={extracted.doctorQualifications || ''} onChange={(e) => updateField('doctorQualifications', e.target.value)} placeholder="MBBS, MD" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-pname">{t('ai.ocr.patientName')}</Label>
                  <Input id="ocr-pname" value={extracted.patientName || ''} onChange={(e) => updateField('patientName', e.target.value)} placeholder={t('pat.patientName')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-page">{t('ai.ocr.patientAge')}</Label>
                  <Input id="ocr-page" value={extracted.patientAge || ''} onChange={(e) => updateField('patientAge', e.target.value)} placeholder="e.g. 45 yrs" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-pwt">{t('ai.ocr.patientWeight')}</Label>
                  <Input id="ocr-pwt" value={extracted.patientWeight || ''} onChange={(e) => updateField('patientWeight', e.target.value)} placeholder="e.g. 60 kg" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ocr-issued">{t('ai.ocr.issuedAt')}</Label>
                  <Input id="ocr-issued" type="date" value={extracted.issuedAt?.slice(0, 10) || ''} onChange={(e) => updateField('issuedAt', e.target.value)} />
                </div>
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="ocr-dx">{t('ai.ocr.diagnosis')}</Label>
                  <Input id="ocr-dx" value={extracted.diagnosis || ''} onChange={(e) => updateField('diagnosis', e.target.value)} placeholder="Diagnosis (if visible)" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ocr-notes">{t('ai.ocr.notes')}</Label>
                <Textarea id="ocr-notes" rows={2} value={extracted.notes || ''} onChange={(e) => updateField('notes', e.target.value)} placeholder="Instructions / notes" />
              </div>
            </CardContent>
          </Card>

          {/* Medicines */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="font-semibold flex items-center gap-2">
                  <Pill className="h-4 w-4 text-primary" />
                  {t('ai.ocr.medicines')}
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addItem}>
                  <Plus className="h-3.5 w-3.5" /> {t('ai.ocr.addItem')}
                </Button>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden space-y-3 max-h-[40vh] overflow-y-auto pr-1">
                {extracted.medicines.map((it, i) => (
                  <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2 relative">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">#{i + 1}</span>
                      <Button type="button" size="icon" variant="ghost" className="min-h-12 min-w-12" onClick={() => removeItem(i)} aria-label={t('ai.ocr.removeItem')}>
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <Input placeholder={t('ai.ocr.medicineName')} value={it.medicineName} onChange={(e) => updateItem(i, 'medicineName', e.target.value)} />
                    <div className="grid grid-cols-2 gap-2">
                      <Input placeholder={t('ai.ocr.strength')} value={it.strength || ''} onChange={(e) => updateItem(i, 'strength', e.target.value)} />
                      <Input placeholder={t('ai.ocr.dosage')} value={it.dosage || ''} onChange={(e) => updateItem(i, 'dosage', e.target.value)} />
                      <Input placeholder={t('ai.ocr.frequency')} value={it.frequency || ''} onChange={(e) => updateItem(i, 'frequency', e.target.value)} />
                      <Input placeholder={t('ai.ocr.duration')} value={it.duration || ''} onChange={(e) => updateItem(i, 'duration', e.target.value)} />
                      <Input type="number" min={1} placeholder={t('ai.ocr.quantity')} value={it.quantity ?? 1} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)} />
                      <Input placeholder={t('ai.ocr.instructions')} value={it.instructions || ''} onChange={(e) => updateItem(i, 'instructions', e.target.value)} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block rounded-md border">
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
                          <Input value={it.medicineName} onChange={(e) => updateItem(i, 'medicineName', e.target.value)} placeholder={t('pat.medicineName')} aria-label={t('pat.medicineName')} className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.strength || ''} onChange={(e) => updateItem(i, 'strength', e.target.value)} placeholder="500mg" aria-label="Strength" className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.dosage || ''} onChange={(e) => updateItem(i, 'dosage', e.target.value)} placeholder="1 tab" aria-label="Dosage" className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.frequency || ''} onChange={(e) => updateItem(i, 'frequency', e.target.value)} placeholder="BD" aria-label="Frequency" className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.duration || ''} onChange={(e) => updateItem(i, 'duration', e.target.value)} placeholder="5 days" aria-label="Duration" className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Input type="number" min={1} value={it.quantity ?? 1} onChange={(e) => updateItem(i, 'quantity', parseInt(e.target.value) || 1)} aria-label="Quantity" className="h-11 w-16" />
                        </TableCell>
                        <TableCell>
                          <Input value={it.instructions || ''} onChange={(e) => updateItem(i, 'instructions', e.target.value)} placeholder={t('pat.afterFood')} aria-label={t('pat.afterFood')} className="h-11" />
                        </TableCell>
                        <TableCell>
                          <Button type="button" size="icon" variant="ghost" className="min-h-12 min-w-12" onClick={() => removeItem(i)} aria-label={t('ai.ocr.removeItem')}>
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button variant="outline" onClick={() => setView('prescriptions')} disabled={saving}>{t('common.cancel')}</Button>
                <Button onClick={save} disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {saving ? t('ai.ocr.creating') : t('ai.ocr.createRx')}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Raw OCR text (collapsed-style) */}
          {rawText && (
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="text-xs font-medium text-muted-foreground">{t('pat.rawOcr')}</div>
                <pre className="text-[13px] whitespace-pre-wrap bg-muted/40 rounded-md p-3 max-h-48 overflow-y-auto">{rawText}</pre>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {!extracted && !extracting && !file && (
        <EmptyState
          icon={ScanText}
          title={t('ai.ocr.title')}
          message={t('ai.ocr.subtitle')}
        />
      )}
    </div>
  )
}

