'use client'

import { enqueueMedicineRequest } from '@/lib/offline/outbox'
import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Slider } from '@/components/ui/slider'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Loader2, Megaphone, Navigation, MapPin, Camera, FileText, Pill } from 'lucide-react'
import { toast } from 'sonner'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'

interface Prescription {
  id: string
  doctorName: string | null
  issuedAt: string | null
  items: { medicineName: string }[]
}

export function RequestCreate() {
  const t = useT()
  const viewParams = useAppStore((s) => s.viewParams)
  const setView = useAppStore((s) => s.setView)

  const [medicineName, setMedicineName] = React.useState(viewParams.medicineName || '')
  const [quantity, setQuantity] = React.useState(1)
  const [radiusKm, setRadiusKm] = React.useState(10)
  const [notes, setNotes] = React.useState('')
  const [prescriptionId, setPrescriptionId] = React.useState('')
  const [prescriptions, setPrescriptions] = React.useState<Prescription[]>([])
  const [submitting, setSubmitting] = React.useState(false)
  const [coords, setCoords] = React.useState<{ lat: number; lng: number } | null>(null)
  const [coordsLoading, setCoordsLoading] = React.useState(true)

  // Load prescriptions
  React.useEffect(() => {
    api.get<{ items: Prescription[] }>('/prescriptions')
      .then((d) => setPrescriptions(d.items || []))
      .catch(() => {})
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

  const handleSubmit = async () => {
    if (!medicineName.trim()) {
      toast.error(t('pat.medicineNameRequired'))
      return
    }
    if (!coords) {
      toast.error(t('geo.locationNeededBody'))
      requestCoords()
      return
    }
    setSubmitting(true)
    try {
      await api.post('/medicine-requests', {
        medicineName: medicineName.trim(),
        quantity,
        radiusKm,
        lat: coords.lat,
        lng: coords.lng,
        pincode: null,
        notes: notes || undefined,
        prescriptionId: prescriptionId || undefined,
      })
      toast.success(t('req.created'))
      setView('request-list')
    } catch (e: any) {
      if (e?.code === 'NETWORK_ERROR' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        await enqueueMedicineRequest({ medicineName: medicineName.trim(), quantity, radiusKm, lat: coords.lat, lng: coords.lng, pincode: null, notes: notes || undefined, prescriptionId: prescriptionId || undefined })
        toast.info(t('offline.savedOffline'))
        setView('request-list')
        return
      }
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 pb-10 text-sw-ink sm:space-y-8">
      <button onClick={() => setView('find-medicine')} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest transition-colors hover:bg-sw-sage">
        <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
      </button>

      <div>
        <Eyebrow>{t('pat2.request.eyebrow')}</Eyebrow>
        <h1 className="mt-2 text-3xl font-medium leading-[1.2] tracking-tight text-sw-forest sm:text-4xl">{t('pat2.request.title')} <span className="text-sw-olive">{t('pat2.request.accent')}</span></h1>
        <p className="mt-2 max-w-prose text-base leading-relaxed text-sw-muted">{t('req.subtitle')}</p>
      </div>

      {/* Photo-first hero: prescription / packet photo is the fastest way
          for a pharmacy to identify the exact medicine. Gradient panel
          stands in for photography. */}
      <div className="relative overflow-hidden rounded-[2rem] bg-[linear-gradient(165deg,var(--sw-olive)_0%,var(--sw-forest)_55%,var(--sw-forest-deep)_100%)] p-5 sm:p-8">
        <span aria-hidden className="absolute -end-16 -top-24 h-64 w-64 rounded-full bg-sw-lime/30" />
        <span aria-hidden className="absolute end-10 top-16 hidden h-72 w-72 rounded-full border border-white/40 lg:block" />
        <FrostedCard padding="lg" className="relative z-10 max-w-md rounded-[1.75rem]">
          <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <Camera className="h-8 w-8" />
          </span>
          <p className="mt-4 text-xl font-semibold leading-snug text-sw-forest">{t('pat2.request.photoTitle')}</p>
          <p className="mt-2 text-base leading-relaxed text-sw-muted">{t('pat2.request.photoHint')}</p>
          <div className="mt-5">
            <ArrowButton variant="outline" onClick={() => setView('prescriptions')}>
              <span className="inline-flex items-center gap-2">
                <FileText className="h-5 w-5" aria-hidden /> {t('rx.upload')}
              </span>
            </ArrowButton>
          </div>
        </FrostedCard>
      </div>

      <Card>
        <CardContent className="space-y-5 pt-6">
          <div className="space-y-2">
            <Label htmlFor="req-med" className="flex items-center gap-2 text-base font-semibold text-sw-forest"><Pill className="h-5 w-5 text-sw-olive" aria-hidden />{t('req.medicine')} *</Label>
            <Input
              id="req-med"
              value={medicineName}
              onChange={(e) => setMedicineName(e.target.value)}
              placeholder={t('pat2.request.medicinePlaceholder')}
              className="text-lg font-medium"
              autoFocus
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="req-qty" className="text-base font-semibold text-sw-forest">{t('req.quantity')}</Label>
              <Input
                id="req-qty"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="req-radius" className="flex items-center gap-2 text-base font-semibold text-sw-forest">
                  <Navigation className="h-5 w-5 text-sw-olive" aria-hidden />
                  {t('req.radius')}
                </Label>
                <span className="rounded-full bg-sw-lime px-3 py-1 text-base font-bold tabular-nums text-sw-forest">{radiusKm} km</span>
              </div>
              <Slider
                id="req-radius"
                aria-label={t('med.search.radius')}
                className="min-h-12"
                value={[radiusKm]}
                onValueChange={(v) => setRadiusKm(v[0])}
                min={5}
                max={50}
                step={5}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="req-notes" className="text-base font-semibold text-sw-forest">{t('req.notes')}</Label>
            <Textarea
              id="req-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('pat2.request.notesPlaceholder')}
              className="rounded-[20px] text-base"
              rows={3}
            />
          </div>

          <div className="space-y-2">
            <Label className="flex items-center gap-2 text-base font-semibold text-sw-forest"><FileText className="h-5 w-5 text-sw-olive" aria-hidden />{t('req.prescription')}</Label>
            {prescriptions.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-sw-olive/60 bg-sw-sage p-5 text-base leading-relaxed text-sw-muted">
                {t('pat.noRxUploaded')} <button type="button" onClick={() => setView('prescriptions')} className="inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">{t('pat.uploadOne')}</button> {t('pat.forRxMedicines')}
              </div>
            ) : (
              <Select value={prescriptionId || undefined} onValueChange={setPrescriptionId}>
                <SelectTrigger className="w-full rounded-full">
                  <SelectValue placeholder={t('pat.noRxAttached')} />
                </SelectTrigger>
                <SelectContent>
                  {prescriptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.doctorName || t('rx.doctor')} —{' '}
                      {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : '—'}{' '}
                      ({t('pat2.request.itemsCount', { count: p.items?.length || 0 })})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-[1.25rem] bg-sw-sage px-5 py-3 text-base text-sw-forest">
            <MapPin className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
            {coordsLoading ? t('pat.detectingLocation') : coords ? (
              <span>{t('pat2.request.broadcastingFrom', { lat: coords.lat.toFixed(3), lng: coords.lng.toFixed(3) })}</span>
            ) : (
              <>
                <span className="min-w-0 flex-1">{t('geo.locationNeededBody')}</span>
                <Button type="button" variant="outline" className="min-h-12 px-5" onClick={requestCoords}>
                  {t('geo.allowLocation')}
                </Button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <ArrowButton onClick={handleSubmit} disabled={submitting || coordsLoading || !coords} className="flex-1 justify-center sm:flex-none sm:px-8">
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
