'use client'

import { enqueueMedicineRequest } from '@/lib/offline/outbox'
import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { fmtDate, useInFlightGuard } from './kit'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Loader2, Megaphone, Navigation, MapPin, Camera, FileText, Pill, X, Check } from 'lucide-react'
import { toast } from 'sonner'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'
import { RadiusChips, INDIA_RADIUS_KM } from '@/components/app/common/radius-chips'

interface Prescription {
  id: string
  doctorName: string | null
  issuedAt: string | null
  items: { medicineName: string }[]
}

export function RequestCreate() {
  const t = useT()
  const guard = useInFlightGuard()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)

  const draft = React.useMemo(() => {
    try { return JSON.parse(sessionStorage.getItem('swasth-request-draft') || 'null') } catch { return null }
  }, [])
  const [medicineName, setMedicineName] = React.useState(viewParams.medicineName || draft?.medicineName || '')
  const [quantity, setQuantity] = React.useState(Math.min(1000, Math.max(1, Number(draft?.quantity) || 1)))
  const [radiusKm, setRadiusKm] = React.useState(
    [50, 100, 200, 500, INDIA_RADIUS_KM].includes(Number(draft?.radiusKm)) ? Number(draft.radiusKm) : 50,
  )
  const [notes, setNotes] = React.useState(draft?.notes || '')
  const [pincode, setPincode] = React.useState(draft?.pincode || '')
  const [rxLoadError, setRxLoadError] = React.useState(false)
  const [formError, setFormError] = React.useState('')
  React.useEffect(() => {
    try {
      sessionStorage.setItem('swasth-request-draft', JSON.stringify({ medicineName, quantity, radiusKm, notes, pincode }))
    } catch { /* ignore */ }
  }, [medicineName, quantity, radiusKm, notes, pincode])
  const [prescriptionId, setPrescriptionId] = React.useState('')
  const [parchiPreview, setParchiPreview] = React.useState<string | null>(null)
  const [parchiUploading, setParchiUploading] = React.useState(false)
  const parchiInputRef = React.useRef<HTMLInputElement>(null)
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [submitting, setSubmitting] = React.useState(false)
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null)
  const [coordsLoading, setCoordsLoading] = React.useState(true)

  // Load prescriptions
  React.useEffect(() => {
    api.get<{ items: Prescription[] }>('/prescriptions')
      .then((d) => setPrescriptions(Array.isArray(d.items) ? d.items : []))
      .catch(() => setRxLoadError(true))
  }, [])

  // Geolocation — no silent fallback city (item 27): denied/unavailable
  // leaves coords null and the UI asks; nothing is broadcast from a
  // place the patient is not actually in.
  const requestCoords = React.useCallback(() => {
    setCoordsLoading(true)
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCoords(null)
      setCoordsLoading(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setCoordsLoading(false)
      },
      () => {
        setCoords(null)
          setCoordsLoading(false)
      },
      { timeout: 5000, maximumAge: 60000 }
    )
  }, [])
  React.useEffect(() => { requestCoords() }, [requestCoords])

  // Parchi common point: photo seedha yahin upload hoti hai (camera ya
  // file), prescription ban kar isi request se jud jati hai — alag
  // prescriptions page par jaane ki zaroorat nahi.
  const handleParchiFile = async (file: File | undefined) => {
    if (!file || parchiUploading) return
    setParchiUploading(true)
    setFormError('')
    try {
      const form = new FormData()
      form.append('file', file)
      form.append('bucket', 'prescriptions')
      const upRes = await fetch('/api/v1/uploads/prescription', {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      })
      const upJson = await upRes.json().catch(() => ({} as Record<string, unknown>))
      if (!upRes.ok || !upJson?.success || !upJson.data?.path) {
        throw new Error(t('parchi.uploadFailed'))
      }
      // Durable serve URL (path-based), never the expiring signed URL.
      const documentUrl = `/api/v1/uploads/prescription?bucket=prescriptions&path=${encodeURIComponent(upJson.data.path)}`
      const created = await api.post<{ prescription: { id: string } }>('/prescriptions', { documentUrl })
      if (!created?.prescription?.id) throw new Error(t('parchi.uploadFailed'))
      setPrescriptionId(created.prescription.id)
      setParchiPreview(file.type.startsWith('image/') ? (upJson.data.url as string) : null)
      toast.success(t('parchi.uploaded'))
    } catch (e) {
      toast.error(friendlyError(e, t('parchi.uploadFailed')))
    } finally {
      setParchiUploading(false)
      if (parchiInputRef.current) parchiInputRef.current.value = ''
    }
  }

  const handleSubmit = async () => {
    // Parchi lagi ho to dawai ka naam optional hai — pharmacy photo se
    // padhegi; API ke liye default naam jata hai.
    const effectiveMedicineName = medicineName.trim() || (prescriptionId ? 'Parchi se dawai' : '')
    if (!effectiveMedicineName) { setFormError(t('pat.medicineNameRequired')); return }
    const pinOk = /^[1-9]\d{5}$/.test(pincode.trim())
    if (pincode.trim() && !pinOk) { setFormError(t('pat.validPincode')); return }
    if (!coords && !pinOk) { setFormError(t('geo.locationNeededBody')); return }
    if (!Number.isFinite(quantity) || quantity < 1 || quantity > 1000) { setFormError(t('pat.rxQtyRange')); return }
    setFormError('')
    if (!guard.tryStart('setSubmitting')) return
    setSubmitting(true)
    try {
      await api.post('/medicine-requests', {
        medicineName: effectiveMedicineName,
        quantity,
        radiusKm,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        pincode: pinOk ? pincode.trim() : null,
        notes: notes || undefined,
        prescriptionId: prescriptionId || undefined,
      })
      toast.success(t('req.created'))
      try { sessionStorage.removeItem('swasth-request-draft') } catch { /* ignore */ }
      setView('request-list')
    } catch (e: any) {
      if (e?.code === 'NETWORK_ERROR' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        try {
          await enqueueMedicineRequest({ medicineName: effectiveMedicineName, quantity, radiusKm, lat: coords?.lat, lng: coords?.lng, pincode: pinOk ? pincode.trim() : null, notes: notes || undefined, prescriptionId: prescriptionId || undefined })
          toast.info(t('offline.savedOffline'))
          setView('request-list')
          return
        } catch {
          toast.error(friendlyError(e))
          return
        }
      }
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSubmitting'); setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <BackButton onClick={() => setView('find-medicine')}>{t('common.back')}</BackButton>

      <div>
        <Eyebrow>{t('pat2.request.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">{t('pat2.request.title')} <span className="text-sw-olive">{t('pat2.request.accent')}</span></h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">{t('req.subtitle')}</p>
      </div>

      {/* Photo-first hero: prescription / packet photo is the fastest way
          for a pharmacy to identify the exact medicine. Gradient panel
          stands in for photography. */}
      <div className="p-focal p-rise p-5 sm:p-8">
        <FrostedCard padding="lg" className="relative z-10 max-w-md rounded-card lg:max-w-xl">
          <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <Camera className="h-8 w-8" />
          </span>
          <p className="mt-4 text-xl font-semibold leading-snug text-sw-forest">{t('pat2.request.photoTitle')}</p>
          <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('parchi.uploadHint')}</p>
          <input
            ref={parchiInputRef}
            type="file"
            accept="image/*,.pdf"
            className="sr-only"
            aria-label={t('parchi.upload')}
            onChange={(e) => handleParchiFile(e.target.files?.[0])}
          />
          {prescriptionId && parchiPreview ? (
            <div className="mt-5 space-y-3">
              <img src={parchiPreview} alt={t('parchi.photoAlt')} className="max-h-56 w-full rounded-card object-cover" />
              <p className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                <Check className="h-5 w-5" aria-hidden /> {t('parchi.uploaded')}
              </p>
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap gap-2">
            <ArrowButton variant="outline" disabled={parchiUploading} onClick={() => parchiInputRef.current?.click()}>
              <span className="inline-flex items-center gap-2">
                {parchiUploading
                  ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                  : <Camera className="h-5 w-5" aria-hidden />}
                {parchiUploading ? t('parchi.uploading') : t('parchi.upload')}
              </span>
            </ArrowButton>
            {prescriptionId ? (
              <Button
                type="button"
                variant="ghost"
                className="min-h-12"
                onClick={() => { setPrescriptionId(''); setParchiPreview(null) }}
              >
                <X className="h-5 w-5" aria-hidden /> {t('parchi.remove')}
              </Button>
            ) : null}
          </div>
        </FrostedCard>
      </div>

      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="space-y-2">
            <Label htmlFor="req-med" className="flex items-center gap-2 text-base font-semibold text-sw-forest"><Pill className="h-5 w-5 text-sw-olive" aria-hidden />{prescriptionId ? t('parchi.medicineOptional') : `${t('req.medicine')} *`}</Label>
            <Input
              id="req-med"
              value={medicineName}
              onChange={(e) => setMedicineName(e.target.value)}
              placeholder={t('pat2.request.medicinePlaceholder')}
              className="text-lg font-medium"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="req-qty" className="text-base font-semibold text-sw-forest">{t('req.quantity')}</Label>
              <Input
                id="req-qty"
                type="number"
                min={1}
                max={1000}
                value={quantity}
                onChange={(e) => setQuantity(Math.min(1000, Math.max(1, parseInt(e.target.value) || 1)))}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                <Navigation className="h-5 w-5 text-sw-olive" aria-hidden />
                {t('parchi.radiusChipsLabel')}
              </Label>
              <RadiusChips value={radiusKm} onChange={setRadiusKm} />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="req-notes" className="text-base font-semibold text-sw-forest">{t('req.notes')}</Label>
            <Textarea
              id="req-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('pat2.request.notesPlaceholder')}
              className="rounded-card text-base"
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="request-rx-select" className="flex items-center gap-2 text-base font-semibold text-sw-forest"><FileText className="h-5 w-5 text-sw-olive" aria-hidden />{t('req.prescription')}</Label>
            {rxLoadError ? (
              <div className="rounded-card border border-destructive/40 bg-destructive/5 p-5 text-base" role="alert">
                {t('pat.rxListFailed')}
              </div>
            ) : prescriptions.length === 0 ? (
              <div className="rounded-card border border-dashed border-sw-olive/60 bg-sw-sage p-5 text-base leading-relaxed text-sw-muted">
                {t('pat.noRxUploaded')} <button type="button" onClick={() => setView('prescriptions')} className="inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">{t('pat.uploadOne')}</button> {t('pat.forRxMedicines')}
              </div>
            ) : (
              <Select value={prescriptionId || undefined} onValueChange={(v) => { setPrescriptionId(v); setParchiPreview(null) }}>
                <SelectTrigger id="request-rx-select" className="w-full rounded-full">
                  <SelectValue placeholder={t('pat.noRxAttached')} />
                </SelectTrigger>
                <SelectContent>
                  {prescriptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.doctorName || t('rx.doctor')} —{' '}
                      {p.issuedAt ? fmtDate(p.issuedAt) : '—'}{' '}
                      ({t.plural('pat2.request.itemsCount', p.items?.length || 0)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-card bg-sw-sage px-5 py-3 text-base text-sw-forest">
            <MapPin className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
            {coordsLoading ? t('pat.detectingLocation') : coords ? (
              <span>{radiusKm >= INDIA_RADIUS_KM ? t('parchi.areaIndia') : t('parchi.areaKm', { radius: radiusKm })}</span>
            ) : (
              <>
                <span className="min-w-0 flex-1">{t('pat.requestPinNote')}</span>
                <Input
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="110001" inputMode="numeric" autoComplete="postal-code"
                  aria-label={t('cart.pincode')}
                  className="max-w-36 bg-sw-card"
                />
                <Button type="button" variant="outline" className="min-h-12 px-5" onClick={requestCoords}>
                  {t('geo.allowLocation')}
                </Button>
              </>
            )}
          </div>

          <div className="sw-sticky-cta flex flex-wrap items-center gap-3 rounded-card border border-sw-hairline bg-sw-card/95 p-3 shadow-float sm:static sm:border-0 sm:bg-transparent sm:p-0 sm:shadow-none">
            {formError && <p role="alert" className="w-full text-base font-semibold text-destructive">{formError}</p>}
            <ArrowButton onClick={handleSubmit} disabled={submitting} className="flex-1 justify-center sm:flex-none sm:px-8">
              <span className="inline-flex items-center gap-2">
                {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Megaphone className="h-5 w-5" aria-hidden />}
                {t('req.create')}
              </span>
            </ArrowButton>
            <Button variant="ghost" onClick={() => setView('find-medicine')}>
              {t('common.cancel')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
