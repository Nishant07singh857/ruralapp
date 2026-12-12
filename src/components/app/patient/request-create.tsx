'use client'

import { enqueueMedicineRequest } from '@/lib/offline/outbox'
import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Slider } from '@/components/ui/slider'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Loader2, Megaphone, Navigation, MapPin } from 'lucide-react'
import { toast } from 'sonner'

interface Prescription {
  id: string
  doctorName: string | null
  issuedAt: string | null
  items: { medicineName: string }[]
}

const DEFAULT_LAT = 28.6139
const DEFAULT_LNG = 77.209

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

  // Geolocation
  React.useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setCoords({ lat: DEFAULT_LAT, lng: DEFAULT_LNG })
      setCoordsLoading(false)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setCoordsLoading(false)
      },
      () => {
        setCoords({ lat: DEFAULT_LAT, lng: DEFAULT_LNG })
        setCoordsLoading(false)
      },
      { timeout: 5000, maximumAge: 60000 }
    )
  }, [])

  const handleSubmit = async () => {
    if (!medicineName.trim()) {
      toast.error(t('pat.medicineNameRequired'))
      return
    }
    if (!coords) {
      toast.error(t('pat.locating'))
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
    <div className="space-y-4 pb-4 max-w-2xl">
      <button
        onClick={() => setView('find-medicine')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Megaphone className="h-5 w-5 text-primary" />
            {t('req.title')}
          </CardTitle>
          <CardDescription>{t('req.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="req-med">{t('req.medicine')} *</Label>
            <Input
              id="req-med"
              value={medicineName}
              onChange={(e) => setMedicineName(e.target.value)}
              placeholder="e.g. Crocin 500mg"
              autoFocus
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="req-qty">{t('req.quantity')}</Label>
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
                <Label htmlFor="req-radius" className="flex items-center gap-1.5">
                  <Navigation className="h-3.5 w-3.5 text-primary" />
                  {t('req.radius')}
                </Label>
                <span className="text-sm font-medium tabular-nums">{radiusKm} km</span>
              </div>
              <Slider
                id="req-radius"
                value={[radiusKm]}
                onValueChange={(v) => setRadiusKm(v[0])}
                min={5}
                max={50}
                step={5}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="req-notes">{t('req.notes')}</Label>
            <Textarea
              id="req-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Brand preferences, generic alternative OK, urgency, etc."
              rows={3}
            />
          </div>

          <div className="space-y-1.5">
            <Label>{t('req.prescription')}</Label>
            {prescriptions.length === 0 ? (
              <div className="rounded-md border border-dashed border-border/60 p-3 text-sm text-muted-foreground">
                {t('pat.noRxUploaded')} <button onClick={() => setView('prescriptions')} className="text-primary hover:underline">{t('pat.uploadOne')}</button> {t('pat.forRxMedicines')}
              </div>
            ) : (
              <Select value={prescriptionId || undefined} onValueChange={setPrescriptionId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t('pat.noRxAttached')} />
                </SelectTrigger>
                <SelectContent>
                  {prescriptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.doctorName || 'Doctor'} —{' '}
                      {p.issuedAt ? new Date(p.issuedAt).toLocaleDateString() : '—'}{' '}
                      ({p.items?.length || 0} items)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs text-muted-foreground rounded-md bg-muted/40 px-3 py-2">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            {coordsLoading ? t('pat.detectingLocation') : (
              <span>Broadcasting from lat {coords?.lat.toFixed(3)}, lng {coords?.lng.toFixed(3)} (fallback Delhi if blocked)</span>
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <Button onClick={handleSubmit} disabled={submitting || coordsLoading} className="flex-1">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
              {t('req.create')}
            </Button>
            <Button variant="outline" onClick={() => setView('find-medicine')}>
              {t('common.cancel')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
