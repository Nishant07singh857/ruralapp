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
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { FileText, Plus, X, Loader2, Calendar, User, Upload, Pill, ScanText } from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, StatusBadge,
} from '@/components/app/common/states'
import { FileUpload } from '@/components/app/common/file-upload'
import { toast } from 'sonner'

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
  documentUrl: string | null
  notes: string | null
  issuedAt: string | null
  createdAt: string
  items: RxItem[]
}

function emptyItem(): RxItem {
  return { medicineName: '', strength: '', dosage: '', frequency: '', duration: '', quantity: 1, instructions: '' }
}

export function PrescriptionsView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Prescription | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  // form
  const [doctorName, setDoctorName] = React.useState('')
  const [notes, setNotes] = React.useState('')
  const [documentUrl, setDocumentUrl] = React.useState('')
  const [issuedAt, setIssuedAt] = React.useState('')
  const [items, setItems] = React.useState<RxItem[]>([emptyItem()])

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await api.get<{ items: Prescription[] }>('/prescriptions')
      setPrescriptions(data.items || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const resetForm = () => {
    setDoctorName('')
    setNotes('')
    setDocumentUrl('')
    setIssuedAt('')
    setItems([emptyItem()])
  }

  const handleAddItem = () => setItems((p) => [...p, emptyItem()])
  const handleRemoveItem = (i: number) => setItems((p) => p.filter((_, idx) => idx !== i))
  const handleItemChange = (i: number, field: keyof RxItem, value: any) =>
    setItems((p) => p.map((it, idx) => (idx === i ? { ...it, [field]: value } : it)))

  const handleSubmit = async () => {
    const validItems = items.filter((it) => it.medicineName.trim())
    if (!documentUrl && validItems.length === 0) {
      toast.error(t('pat.addItemOrDocument'))
      return
    }
    setSubmitting(true)
    try {
      await api.post('/prescriptions', {
        doctorName: doctorName || undefined,
        notes: notes || undefined,
        documentUrl: documentUrl || undefined,
        issuedAt: issuedAt || undefined,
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
      toast.success(t('pat.rxUploaded'))
      setUploadOpen(false)
      resetForm()
      load()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  const openDetail = (p: Prescription) => {
    setSelected(p)
    setDetailOpen(true)
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold">{t('rx.title')}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t('pat.rxSub')}</p>
        </div>
        <Button onClick={() => setUploadOpen(true)}>
          <Upload className="h-4 w-4" />
          {t('rx.upload')}
        </Button>
      </div>

      {/* AI scan CTA */}
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <ScanText className="h-5 w-5" />
            </div>
            <div>
              <div className="font-medium text-sm">{t('ai.ocr.scanWithAi')}</div>
              <p className="text-xs text-muted-foreground mt-0.5">{t('ai.ocr.scanWithAiDesc')}</p>
            </div>
          </div>
          <Button variant="default" size="sm" onClick={() => setView('prescription-ocr')} className="shrink-0">
            <ScanText className="h-3.5 w-3.5" />
            {t('ai.ocr.scanWithAi')}
          </Button>
        </CardContent>
      </Card>

      {loading ? (
        <LoadingState message={t('common.loading')} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : prescriptions.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={t('rx.empty')}
          message="Upload a paper Rx so a pharmacist can verify it before you order scheduled drugs."
          actionLabel={t('rx.upload')}
          onAction={() => setUploadOpen(true)}
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {prescriptions.map((p) => (
            <Card
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => openDetail(p)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openDetail(p)}
              className="cursor-pointer hover:border-primary/40 hover:shadow-sm transition"
            >
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold truncate flex items-center gap-2">
                    <FileText className="h-4 w-4 text-primary" />
                    {p.doctorName || t('pat.unknownDoctor')}
                  </div>
                  <StatusBadge status={p.status} label={t(`rx.status.${p.status}`)} />
                </div>
                <div className="text-xs text-muted-foreground flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {p.issuedAt
                    ? `${t('rx.issued')} ${new Date(p.issuedAt).toLocaleDateString()}`
                    : `${t('rx.issued')} —`}
                </div>
                <div className="text-xs text-muted-foreground line-clamp-1">
                  {(p.items || []).length > 0
                    ? `${p.items.length} item${p.items.length > 1 ? 's' : ''}: ${p.items.map((i) => i.medicineName).join(', ')}`
                    : 'Document-only prescription'}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Upload dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('rx.upload')}</DialogTitle>
            <DialogDescription>{t('pat.rxManualNote')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="rx-doctor">{t('rx.doctor')}</Label>
                <Input
                  id="rx-doctor"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  placeholder="Dr. Anil Verma"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rx-issued">{t('rx.issued')}</Label>
                <Input
                  id="rx-issued"
                  type="date"
                  value={issuedAt}
                  onChange={(e) => setIssuedAt(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rx-url">{t('pat.document')}</Label>
              <FileUpload
                accept="image/*,application/pdf"
                maxSizeMB={10}
                bucket="prescriptions"
                value={documentUrl || undefined}
                onChange={(res) => setDocumentUrl(res?.url || '')}
              />
              <p className="text-[11px] text-muted-foreground">{t('pat.rxUploadNote')}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rx-notes">{t('rx.notes')}</Label>
              <Textarea
                id="rx-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any extra context (allergies, conditions, etc.)"
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>{t('rx.items')}</Label>
                <Button type="button" size="sm" variant="outline" onClick={handleAddItem}>
                  <Plus className="h-3.5 w-3.5" />{t('pat.addItem')}</Button>
              </div>
              <div className="space-y-2 max-h-[40vh] overflow-y-auto pr-1">
                {items.map((it, i) => (
                  <div key={i} className="rounded-lg border border-border/60 p-3 space-y-2 relative">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">Item {i + 1}</span>
                    {items.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="min-h-12 min-w-12"
                        onClick={() => handleRemoveItem(i)}
                        aria-label={t('pat.removeItem')}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    </div>
                    <Input
                      placeholder="Medicine name *"
                      aria-label="Medicine name"
                      value={it.medicineName}
                      onChange={(e) => handleItemChange(i, 'medicineName', e.target.value)}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder="Strength (e.g. 500mg)"
                        aria-label="Strength"
                        value={it.strength || ''}
                        onChange={(e) => handleItemChange(i, 'strength', e.target.value)}
                      />
                      <Input
                        placeholder="Dosage (e.g. 1 tab)"
                        aria-label="Dosage"
                        value={it.dosage || ''}
                        onChange={(e) => handleItemChange(i, 'dosage', e.target.value)}
                      />
                      <Input
                        placeholder="Frequency (e.g. BD)"
                        aria-label="Frequency"
                        value={it.frequency || ''}
                        onChange={(e) => handleItemChange(i, 'frequency', e.target.value)}
                      />
                      <Input
                        placeholder="Duration (e.g. 5 days)"
                        aria-label="Duration"
                        value={it.duration || ''}
                        onChange={(e) => handleItemChange(i, 'duration', e.target.value)}
                      />
                      <Input
                        type="number"
                        min={1}
                        placeholder={t('req.quantity')}
                        aria-label={t('req.quantity')}
                        value={it.quantity ?? 1}
                        onChange={(e) => handleItemChange(i, 'quantity', parseInt(e.target.value) || 1)}
                      />
                      <Input
                        placeholder="Instructions"
                        aria-label="Instructions"
                        value={it.instructions || ''}
                        onChange={(e) => handleItemChange(i, 'instructions', e.target.value)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              {selected?.doctorName || 'Prescription'}
            </DialogTitle>
            <DialogDescription>
              {selected?.issuedAt
                ? `${t('rx.issued')} ${new Date(selected.issuedAt).toLocaleDateString()}`
                : 'Issued —'}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <StatusBadge status={selected.status} label={t(`rx.status.${selected.status}`)} />
                <span className="text-xs text-muted-foreground">
                  Uploaded {new Date(selected.createdAt).toLocaleDateString()}
                </span>
              </div>

              {selected.documentUrl && (
                <a
                  href={selected.documentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded-md border border-dashed border-border p-3 text-sm text-primary hover:bg-accent transition"
                >
                  View prescription document ↗
                </a>
              )}

              {selected.notes && (
                <div className="text-sm">
                  <div className="text-xs text-muted-foreground">{t('rx.notes')}</div>
                  <div className="mt-0.5">{selected.notes}</div>
                </div>
              )}

              <div>
                <div className="text-xs text-muted-foreground mb-1.5 flex items-center gap-1">
                  <Pill className="h-3 w-3" />
                  {t('rx.items')}
                </div>
                {(selected.items || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('pat.documentOnlyRx')}</p>
                ) : (
                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('cart.medicine')}</TableHead>
                          <TableHead>{t('pat.dosage')}</TableHead>
                          <TableHead>{t('pat.duration')}</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selected.items.map((it) => (
                          <TableRow key={it.id}>
                            <TableCell>
                              <div className="font-medium text-sm">{it.medicineName}</div>
                              {it.strength && <div className="text-[11px] text-muted-foreground">{it.strength}</div>}
                              {it.instructions && (
                                <div className="text-[11px] text-muted-foreground mt-0.5">{it.instructions}</div>
                              )}
                            </TableCell>
                            <TableCell className="text-sm">
                              {it.dosage ? `${it.dosage}` : '—'}
                              {it.frequency && <div className="text-[11px] text-muted-foreground">{it.frequency}</div>}
                            </TableCell>
                            <TableCell className="text-sm">{it.duration || '—'}</TableCell>
                            <TableCell className="text-right tabular-nums">{it.quantity ?? '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => setDetailOpen(false)}>{t('common.close')}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
