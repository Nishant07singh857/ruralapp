'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { LocalizedDialogClose } from '@/components/app/common/confirm-dialog'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { FileText, Plus, X, Loader2, Calendar, Upload, Pill, ScanText, Camera, ShieldCheck } from 'lucide-react'
import { StatusBadge } from '@/components/app/common/states'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'
import {
  ErrorState as DesignErrorState,
  LoadingState as DesignLoadingState,
} from '@/components/design/states'
import { FileUpload } from '@/components/app/common/file-upload'
import { toast } from 'sonner'
import { EmptyArt, AvatarDisc, ListSearch, ShowMore, SortSelect, fmtDate, statusLabel, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { friendlyError } from '@/lib/friendly-error'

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

export function PrescriptionsView({ autoOpenUpload = false }: { autoOpenUpload?: boolean } = {}) {
  const t = useT()
  const guard = useInFlightGuard()
  const setView = useAppStore((s) => s.setView)
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [uploadOpen, setUploadOpen] = React.useState(autoOpenUpload)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<Prescription | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState('newest')
  const visible = useVisibleCount(12, `${search}|${sort}`)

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
      setPrescriptions(Array.isArray(data.items) ? data.items : [])
    } catch (e) {
      setError(friendlyError(e))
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
    if (!doctorName.trim()) { setFormError(t('pat.rxDoctorRequired')); return }
    if (issuedAt && issuedAt > new Date().toISOString().slice(0, 10)) {
      setFormError(t('pat.rxDateFuture')); return
    }
    if (validItems.some((it) => it.quantity != null && (!Number.isFinite(it.quantity) || it.quantity < 1 || it.quantity > 1000))) {
      setFormError(t('pat.rxQtyRange')); return
    }
    if (!documentUrl && validItems.length === 0) {
      setFormError(t('pat.addItemOrDocument'))
      return
    }
    setFormError('')
    if (!guard.tryStart('setSubmitting')) return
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
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  const openDetail = (p: Prescription) => {
    setSelected(p)
    setDetailOpen(true)
  }

  const filtered = prescriptions
    .filter((rx) => {
      const q = search.trim().toLowerCase()
      if (!q) return true
      const names = (rx.items || []).map((i) => i.medicineName || '').join(' ')
      return `${rx.doctorName || ''} ${rx.status || ''} ${names}`.toLowerCase().includes(q)
    })
    .sort((a, b) => sort === 'oldest'
      ? String(a.issuedAt || a.createdAt || '').localeCompare(String(b.issuedAt || b.createdAt || ''))
      : String(b.issuedAt || b.createdAt || '').localeCompare(String(a.issuedAt || a.createdAt || '')))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <div>
        <Eyebrow>{t('pat2.rx.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.rx.title')} <span className="text-sw-olive">{t('pat2.rx.accent')}</span></h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">{t('pat.rxSub')}</p>
      </div>

      {/* Upload hero — the one primary action on this screen. Gradient
          panel stands in for photography. */}
      <div className="p-focal p-rise p-5 sm:p-8">
        <div className="relative z-10 grid items-end gap-5 lg:grid-cols-2">
          <div className="text-white">
            <Eyebrow tone="lime">{t('pat2.rx.heroEyebrow')}</Eyebrow>
            <p className="mt-3 text-[1.75rem] font-medium leading-[1.15] tracking-tight sm:text-[2.125rem]">
              {t('pat2.rx.heroTitle')} <span className="text-sw-lime">{t('pat2.rx.heroAccent')}</span>
            </p>
            <p className="mt-3 flex items-start gap-2 text-base leading-relaxed text-white/85">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-sw-lime" aria-hidden />
              {t('pat2.rx.heroHint')}
            </p>
          </div>
          <FrostedCard padding="lg" className="rounded-card">
            <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
              <Camera className="h-8 w-8" />
            </span>
            <p className="mt-4 text-xl font-semibold leading-snug text-sw-forest">{t('rx.upload')}</p>
            <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('ai.ocr.scanWithAiDesc')}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <ArrowButton variant="lime" onClick={() => setUploadOpen(true)}>
                <span className="inline-flex items-center gap-2">
                  <Upload className="h-5 w-5" aria-hidden /> {t('rx.upload')}
                </span>
              </ArrowButton>
              <Button variant="outline" onClick={() => setView('prescription-ocr')}>
                <ScanText className="h-5 w-5" aria-hidden />
                {t('ai.ocr.scanWithAi')}
              </Button>
            </div>
          </FrostedCard>
        </div>
      </div>

      {error && prescriptions.length > 0 ? (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-destructive/40 bg-destructive/5 p-4 text-base">
          <span className="min-w-0 flex-1">{error}</span>
          <Button variant="outline" size="sm" className="min-h-12 rounded-full px-4" onClick={load}>{t('common.retry')}</Button>
        </p>
      ) : null}
      {prescriptions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <ListSearch value={search} onChange={setSearch}
            placeholder={tOr(t, 'pat2.rx.search', 'Search prescriptions')}
            label={tOr(t, 'pat2.rx.search', 'Search prescriptions')} />
          <SortSelect value={sort} onChange={setSort} label={t('common.sort')}
            options={[
              { value: 'newest', label: tOr(t, 'pat2.common.sortNewest', 'Newest first') },
              { value: 'oldest', label: tOr(t, 'pat2.common.sortOldest', 'Oldest first') },
            ]} />
        </div>
      ) : null}
      {loading && prescriptions.length === 0 ? (
        <DesignLoadingState label={t('common.loading')} rows={3} />
      ) : error && prescriptions.length === 0 ? (
        <DesignErrorState
          title={t('common.error')}
          description={error}
          action={<ArrowButton onClick={load}>{t('common.retry')}</ArrowButton>}
        />
      ) : prescriptions.length === 0 ? (
        <EmptyArt kind="doc"
         
          title={t('rx.empty')}
          sub={t('pat2.rx.emptyMsg')}
          action={
            <ArrowButton onClick={() => setUploadOpen(true)}>
              <span className="inline-flex items-center gap-2">
                <Upload className="h-5 w-5" aria-hidden /> {t('rx.upload')}
              </span>
            </ArrowButton>
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.slice(0, visible.count).map((p) => (
            <Card
              key={p.id}
              className="p-card p-rise relative overflow-hidden transition-[color,background-color,border-color,transform] hover:bg-sw-sage motion-safe:active:scale-[0.99]"
            >
              <CardContent className="space-y-4 p-5 sm:p-6">
                <div className="flex items-start gap-4">
                  {/* Gradient tile stands in for the prescription photo. */}
<AvatarDisc name={p.doctorName} size="size-16" className="text-xl" />
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-lg font-semibold text-sw-ink">
                      <button type="button" onClick={() => openDetail(p)} className="cursor-pointer text-start outline-none after:absolute after:inset-0 after:rounded-card focus-visible:after:ring-[3px] focus-visible:after:ring-sw-olive/50">
                        {p.doctorName || t('pat.unknownDoctor')}
                      </button>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-sm text-sw-muted">
                      <Calendar className="h-4 w-4 shrink-0" aria-hidden />
                      {p.issuedAt
                        ? `${t('rx.issued')} ${fmtDate(p.issuedAt)}`
                        : `${t('rx.issued')} —`}
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <StatusBadge status={p.status} label={statusLabel(t, 'rx.status', p.status)} />
                      {p.status === 'VERIFIED' && (
                        <span className="inline-flex items-center gap-1 text-sm font-semibold text-success">
                          <ShieldCheck className="h-4 w-4" aria-hidden /> {t('pat.verifiedPharmacist')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <p className="line-clamp-2 border-t border-sw-hairline pt-3 text-base text-sw-muted">
                  {(p.items || []).length > 0
                    ? t.plural('pat2.rx.itemsLine', p.items.length, {
                        names: p.items.map((i) => i.medicineName).join(', '),
                      })
                    : t('pat.documentOnlyRx')}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {prescriptions.length > 0 && filtered.length === 0 ? (
        <EmptyArt kind="search" title={tOr(t, 'pat2.common.noMatches', 'No matches found')}
          action={<Button variant="outline" className="min-h-12 rounded-full px-5" onClick={() => setSearch('')}>{tOr(t, 'pat2.common.clearSearch', 'Clear search')}</Button>} />
      ) : null}
      <ShowMore shown={Math.min(visible.count, filtered.length)} total={filtered.length}
        onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
        countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, filtered.length)} of ${filtered.length}`, { shown: Math.min(visible.count, filtered.length), total: filtered.length })} />

      {/* Upload dialog */}
      <Dialog open={uploadOpen} onOpenChange={(o) => { if (!submitting) setUploadOpen(o) }}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle>{t('rx.upload')}</DialogTitle>
            <DialogDescription>{t('pat.rxManualNote')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="rx-doctor">{t('rx.doctor')} *</Label>
                <Input
                  id="rx-doctor"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  placeholder={t('pat2.rx.doctorPlaceholder')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rx-issued">{t('rx.issued')}</Label>
                <Input
                  id="rx-issued"
                  type="date"
                  max={new Date().toISOString().slice(0, 10)}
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
              <p className="text-sm text-sw-muted">{t('pat.rxUploadNote')}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rx-notes">{t('rx.notes')}</Label>
              <Textarea
                id="rx-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('pat2.rx.notesPlaceholder')}
                className="rounded-card text-base"
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink">{t('rx.items')}</span>
                <Button type="button" size="sm" variant="outline" onClick={handleAddItem}>
                  <Plus className="h-5 w-5" aria-hidden />{t('pat.addItem')}</Button>
              </div>
              <div className="space-y-2 max-h-[40vh] overflow-y-auto pe-1">
                {items.map((it, i) => (
                  <div key={i} className="relative space-y-3 rounded-card bg-sw-sage p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-base font-semibold text-sw-forest">{t('pat2.rx.itemN', { n: i + 1 })}</span>
                    {items.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="min-h-12 min-w-12"
                        onClick={() => handleRemoveItem(i)}
                        aria-label={t('pat.removeItem')}
                      >
                        <X className="h-5 w-5" aria-hidden />
                      </Button>
                    )}
                    </div>
                    <Input
                      placeholder={t('pat2.rx.medicineNamePlaceholder')}
                      aria-label={t('pat.medicineName')}
                      value={it.medicineName}
                      onChange={(e) => handleItemChange(i, 'medicineName', e.target.value)}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        placeholder={t('pat2.rx.strengthPlaceholder')}
                        aria-label={t('pat2.rx.strength')}
                        value={it.strength || ''}
                        onChange={(e) => handleItemChange(i, 'strength', e.target.value)}
                      />
                      <Input
                        placeholder={t('pat2.rx.dosagePlaceholder')}
                        aria-label={t('pat.dosage')}
                        value={it.dosage || ''}
                        onChange={(e) => handleItemChange(i, 'dosage', e.target.value)}
                      />
                      <Input
                        placeholder={t('pat2.rx.frequencyPlaceholder')}
                        aria-label={t('pat2.rx.frequency')}
                        value={it.frequency || ''}
                        onChange={(e) => handleItemChange(i, 'frequency', e.target.value)}
                      />
                      <Input
                        placeholder={t('pat2.rx.durationPlaceholder')}
                        aria-label={t('pat.duration')}
                        value={it.duration || ''}
                        onChange={(e) => handleItemChange(i, 'duration', e.target.value)}
                      />
                      <Input
                        type="number"
                        min={1}
                        max={1000}
                        placeholder={t('req.quantity')}
                        aria-label={t('req.quantity')}
                        value={it.quantity ?? 1}
                        onChange={(e) => handleItemChange(i, 'quantity', parseInt(e.target.value) || 1)}
                      />
                      <Input
                        placeholder={t('pat2.rx.instructionsPlaceholder')}
                        aria-label={t('pat2.rx.instructionsPlaceholder')}
                        value={it.instructions || ''}
                        onChange={(e) => handleItemChange(i, 'instructions', e.target.value)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {formError && <p role="alert" className="text-base font-semibold text-destructive">{formError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <ArrowButton onClick={handleSubmit} aria-busy={submitting || undefined} disabled={submitting}>
              <span className="inline-flex items-center gap-2">
                {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload className="h-5 w-5" aria-hidden />}
                {t('rx.upload')}
              </span>
            </ArrowButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto rounded-card sm:max-w-2xl">
          <LocalizedDialogClose />
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-2xl font-medium tracking-tight text-sw-forest pe-12">
              <FileText className="h-6 w-6 shrink-0 text-sw-olive" aria-hidden />
              {selected?.doctorName || t('pat2.rx.prescription')}
            </DialogTitle>
            <DialogDescription className="text-base">
              {selected?.issuedAt
                ? `${t('rx.issued')} ${fmtDate(selected.issuedAt)}`
                : t('pat2.rx.issuedDash')}
            </DialogDescription>
          </DialogHeader>

          {selected && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <StatusBadge status={selected.status} label={statusLabel(t, 'rx.status', selected.status)} />
                <span className="text-sm text-sw-muted">
                  {t('pat2.rx.uploadedOn', { date: fmtDate(selected.createdAt) })}
                </span>
              </div>

              {selected.documentUrl && (
                <a
                  href={selected.documentUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-14 items-center gap-2 rounded-full border border-dashed border-sw-olive/60 bg-sw-sage px-5 text-base font-bold text-sw-forest transition-colors hover:bg-sw-mint"
                >
                  <FileText className="h-5 w-5" aria-hidden /> {t('pat2.rx.viewDocument')} ↗
                </a>
              )}

              {selected.notes && (
                <div className="text-base">
                  <div className="text-sm text-sw-muted">{t('rx.notes')}</div>
                  <div className="mt-0.5">{selected.notes}</div>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-base font-semibold text-sw-forest">
                  <Pill className="h-5 w-5 text-sw-olive" aria-hidden />
                  {t('rx.items')}
                </div>
                {(selected.items || []).length === 0 ? (
                  <p className="text-base text-sw-muted">{t('pat.documentOnlyRx')}</p>
                ) : (
                  <div className="overflow-hidden rounded-card border border-sw-hairline">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t('cart.medicine')}</TableHead>
                          <TableHead>{t('pat.dosage')}</TableHead>
                          <TableHead>{t('pat.duration')}</TableHead>
                          <TableHead className="text-end">{t('cart.qty')}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selected.items.map((it) => (
                          <TableRow key={it.id}>
                            <TableCell>
                              <div className="text-base font-semibold text-sw-ink">{it.medicineName}</div>
                              {it.strength && <div className="text-sm text-sw-muted">{it.strength}</div>}
                              {it.instructions && (
                                <div className="text-sm text-sw-muted mt-0.5">{it.instructions}</div>
                              )}
                            </TableCell>
                            <TableCell className="text-base">
                              {it.dosage ? `${it.dosage}` : '—'}
                              {it.frequency && <div className="text-sm text-sw-muted">{it.frequency}</div>}
                            </TableCell>
                            <TableCell className="text-base">{it.duration || '—'}</TableCell>
                            <TableCell className="text-end tabular-nums">{it.quantity ?? '—'}</TableCell>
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
