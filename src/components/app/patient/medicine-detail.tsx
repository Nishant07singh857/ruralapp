'use client'

import dynamic from 'next/dynamic'

const SubstitutesPanel = dynamic(() => import('./substitutes-panel').then(m => m.SubstitutesPanel), { ssr: false })

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ArrowLeft, MapPin, Clock, Plus, Megaphone, FileText, AlertTriangle, Package,
} from 'lucide-react'
import {
  LoadingState, EmptyState, ErrorState, AvailabilityPill, Currency, Freshness,
} from '@/components/app/common/states'
import { MedicineImage } from '@/components/app/common/medicine-image'
import { toast } from 'sonner'

interface Medicine {
  id: string
  name: string
  genericName: string | null
  composition: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  category: string | null
  prescriptionRequired: boolean
  schedule: string | null
  hsnCode: string | null
  mrp: number | null
  description: string | null
  imageUrl: string | null
}

interface PharmacyAvail {
  pharmacyId: string
  pharmacyName: string
  pharmacyRating: number
  pharmacyAddress: string
  city: string | null
  distanceKm: number | null
  etaMinutes: number | null
  quantity: number
  mrp: number
  sellingPrice: number
  availabilityStatus: string
  expiryDate: string | null
  batchNumber: string | null
  updatedAt: string
}

export function MedicineDetail() {
  const t = useT()
  const id = useAppStore((s) => s.viewParams.id)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)

  const [medicine, setMedicine] = React.useState<Medicine | null>(null)
  const [availability, setAvailability] = React.useState<PharmacyAvail[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    if (!id) return
    setLoading(true)
    setError(null)
    try {
      // Get coords if available
      let lat: number | undefined
      let lng: number | undefined
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        await new Promise<void>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => { lat = pos.coords.latitude; lng = pos.coords.longitude; resolve() },
            () => resolve(),
            { timeout: 3000, maximumAge: 60000 }
          )
        })
      }
      const query = lat != null && lng != null ? `?lat=${lat}&lng=${lng}` : ''
      const data = await api.get<{ medicine: Medicine; availability: PharmacyAvail[] }>(`/medicines/${id}${query}`)
      setMedicine(data.medicine)
      setAvailability(data.availability || [])
    } catch (e: any) {
      setError(e.message)
      toast.error(e.message)
    } finally {
      setLoading(false)
    }
  }, [id])

  React.useEffect(() => {
    load()
  }, [load])

  if (!id) {
    return <EmptyState icon={Package} title={t('pat.medicineNotSelected')} message={t('pat.pickMedicineMsg')} actionLabel={t('nav.findMedicine')} onAction={() => setView('find-medicine')} />
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!medicine) return <EmptyState icon={Package} title={t('pat.medicineNotFound')} actionLabel={t('common.back')} onAction={() => setView('find-medicine')} />

  const handleAdd = (p: PharmacyAvail) => {
    addToCart({
      pharmacyId: p.pharmacyId,
      pharmacyName: p.pharmacyName,
      medicineId: medicine.id,
      medicineName: medicine.name,
      quantity: 1,
      price: p.sellingPrice,
      mrp: p.mrp,
      prescriptionRequired: medicine.prescriptionRequired,
    })
    toast.success(t('pat.addedToCartName', { name: medicine.name }))
  }

  return (
    <div className="space-y-4 pb-4">
      <button
        onClick={() => setView('find-medicine')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>

      {/* Medicine info */}
      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-start gap-4">
                <MedicineImage name={medicine.name} imageUrl={medicine.imageUrl} size="lg" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-xl md:text-2xl font-semibold">{medicine.name}</h1>
                    {medicine.prescriptionRequired ? (
                      <Badge variant="outline" className="text-destructive bg-destructive/10 border-destructive/40">Rx</Badge>
                    ) : (
                      <Badge variant="outline" className="text-success bg-secondary border-border">OTC</Badge>
                    )}
                  </div>
                  {medicine.genericName && (
                    <p className="text-sm text-muted-foreground mt-0.5">{medicine.genericName}</p>
                  )}
                  <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3 gap-y-1">
                    {medicine.manufacturer && <span>{medicine.manufacturer}</span>}
                    {medicine.strength && <span>• {medicine.strength}</span>}
                    {medicine.form && <span>• {medicine.form}</span>}
                    {medicine.packSize && <span>• {medicine.packSize}</span>}
                  </div>
                  {medicine.category && (
                    <div className="mt-1">
                      <Badge variant="secondary" className="text-[13px]">{medicine.category}</Badge>
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-lg font-semibold"><Currency amount={medicine.mrp} /></div>
              <div className="text-[13px] text-muted-foreground">MRP</div>
            </div>
          </div>

          {medicine.prescriptionRequired && (
            <button
              onClick={() => setView('prescriptions')}
              className="w-full flex items-center gap-2 text-xs text-warning bg-secondary border border-border rounded-md px-3 py-3 min-h-11 hover:bg-secondary transition text-left"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="flex-1">
                {t('med.prescriptionRequired')}
                {medicine.schedule && /H1?|X/i.test(medicine.schedule) ? ` (Schedule ${medicine.schedule})` : ''}
                {' '}— {t('gate.cartWarn')}
              </span>
              <FileText className="h-3.5 w-3.5" />
            </button>
          )}

          {medicine.composition && (
            <div className="text-sm">
              <span className="text-muted-foreground">Composition: </span>
              <span className="font-medium">{medicine.composition}</span>
            </div>
          )}
          {medicine.description && (
            <p className="text-sm text-muted-foreground">{medicine.description}</p>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {medicine.schedule && (
              <div className="rounded-md bg-muted/40 px-2.5 py-2">
                <div className="text-muted-foreground">{t('pat.schedule')}</div>
                <div className="font-medium">{medicine.schedule}</div>
              </div>
            )}
            {medicine.hsnCode && (
              <div className="rounded-md bg-muted/40 px-2.5 py-2">
                <div className="text-muted-foreground">{t('pat.hsnCode')}</div>
                <div className="font-medium">{medicine.hsnCode}</div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Availability */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Package className="h-4 w-4 text-primary" />{t('pat.availabilityAt')}</CardTitle>
        </CardHeader>
        <CardContent className="p-3 sm:p-4">
          {availability.length === 0 ? (
            <EmptyState
              icon={Package}
              title={t('pat.noLiveAvailability')}
              message="Broadcast a request — pharmacies will respond with stock & price."
              actionLabel={t('med.broadcast')}
              onAction={() => setView('request-create', { medicineName: medicine.name })}
            />
          ) : (
            <>
              {/* Mobile card layout */}
              <div className="md:hidden space-y-2">
                {availability.map((p) => (
                  <div key={p.pharmacyId} className="rounded-lg border border-border/60 p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{p.pharmacyName}</div>
                        <div className="text-[13px] text-muted-foreground flex items-center gap-0.5 mt-0.5">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{p.pharmacyAddress}{p.city ? `, ${p.city}` : ''}</span>
                        </div>
                      </div>
                      <AvailabilityPill status={p.availabilityStatus} t={t} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                      <span>{p.distanceKm != null ? `${p.distanceKm} km` : '—'}</span>
                      <span className="inline-flex items-center gap-0.5">
                        <Clock className="h-3 w-3" /> {p.etaMinutes != null ? `${p.etaMinutes} min` : '—'}
                      </span>
                      <span>Qty: {p.quantity}</span>
                      <span className="font-medium text-foreground"><Currency amount={p.sellingPrice} /></span>
                      <Freshness updatedAt={p.updatedAt} />
                    </div>
                    <Button
                      size="sm"
                      className="w-full"
                      disabled={p.availabilityStatus === 'OUT_OF_STOCK'}
                      onClick={() => handleAdd(p)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t('med.add')}
                    </Button>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('med.pharmacy')}</TableHead>
                      <TableHead className="text-right">{t('med.distance')}</TableHead>
                      <TableHead className="text-right">ETA</TableHead>
                      <TableHead>{t('pat.availability')}</TableHead>
                      <TableHead className="text-right">{t('med.price')}</TableHead>
                      <TableHead className="text-right">{t('pat.action')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {availability.map((p) => (
                      <TableRow key={p.pharmacyId}>
                        <TableCell>
                          <div className="font-medium text-sm">{p.pharmacyName}</div>
                          <div className="text-[13px] text-muted-foreground truncate max-w-xs">
                            {p.pharmacyAddress}{p.city ? `, ${p.city}` : ''}
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {p.distanceKm != null ? `${p.distanceKm} km` : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {p.etaMinutes != null ? `${p.etaMinutes} min` : '—'}
                        </TableCell>
                        <TableCell>
                          <AvailabilityPill status={p.availabilityStatus} t={t} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Currency amount={p.sellingPrice} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            disabled={p.availabilityStatus === 'OUT_OF_STOCK'}
                            onClick={() => handleAdd(p)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {t('med.add')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Broadcast CTA */}
      <Card className="border-dashed">
        <CardContent className="p-4 flex flex-col sm:flex-row items-start sm:items-center gap-3 justify-between">
          <div>
            <div className="font-medium text-sm flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-primary" />
              {t('med.broadcast')}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Can&apos;t find it? Broadcast to all verified pharmacies nearby.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => setView('request-create', { medicineName: medicine.name })}>
            <Megaphone className="h-3.5 w-3.5" />
            Broadcast request
          </Button>
        </CardContent>
      </Card>
      {medicine?.id ? <SubstitutesPanel medicineId={medicine.id} /> : null}
    </div>
  )
}
