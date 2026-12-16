'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft, Loader2, Save, Info, Pill, ShieldCheck,
} from 'lucide-react'
import {
  ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'

interface Medicine {
  id: string
  name: string
  genericName: string | null
  manufacturer: string | null
  strength: string | null
  form: string | null
  packSize: string | null
  prescriptionRequired: boolean
  mrp: number | null
}

const AVAILABILITY_OPTIONS = [
  { value: 'AVAILABLE', label: 'pro3.pharm.availAvailable' },
  { value: 'LIMITED', label: 'pro3.pharm.availLimited' },
  { value: 'OUT_OF_STOCK', label: 'pro3.pharm.availOutOfStock' },
  { value: 'CAN_SOURCE', label: 'pro3.pharm.availCanSource' },
] as const

export function PhInventoryAdd() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const pharmacyId = session?.pharmacyId

  const [medicines, setMedicines] = React.useState<Medicine[]>([])
  const [loadingMeds, setLoadingMeds] = React.useState(true)
  const [submitting, setSubmitting] = React.useState(false)

  // form
  const [medicineId, setMedicineId] = React.useState('')
  const [quantity, setQuantity] = React.useState<string>('10')
  const [mrp, setMrp] = React.useState<string>('')
  const [sellingPrice, setSellingPrice] = React.useState<string>('')
  const [batchNumber, setBatchNumber] = React.useState<string>('')
  const [expiryDate, setExpiryDate] = React.useState<string>('')
  const [availabilityStatus, setAvailabilityStatus] = React.useState<string>('AVAILABLE')
  const [availabilityTouched, setAvailabilityTouched] = React.useState(false)

  React.useEffect(() => {
    let active = true
    setLoadingMeds(true)
    api.get<{ items: Medicine[] }>('/medicines?limit=200')
      .then((data) => {
        if (active) setMedicines(data.items || [])
      })
      .catch((e: any) => {
        if (active) toast.error(e.message)
      })
      .finally(() => {
        if (active) setLoadingMeds(false)
      })
    return () => { active = false }
  }, [])

  // Auto-fill MRP from selected medicine
  const selectedMed = medicines.find((m) => m.id === medicineId)
  React.useEffect(() => {
    if (selectedMed?.mrp && !mrp) {
      // medicine.mrp is paise; the form fields are rupees for humans
      setMrp(String(paiseToRupees(selectedMed.mrp)))
      if (!sellingPrice) setSellingPrice(String(paiseToRupees(selectedMed.mrp)))
    }
  }, [selectedMed, mrp, sellingPrice])

  // Auto-derive availability from quantity if user didn't explicitly choose
  React.useEffect(() => {
    if (availabilityTouched) return
    const qty = parseInt(quantity) || 0
    const derived = qty === 0 ? 'OUT_OF_STOCK' : qty <= 5 ? 'LIMITED' : 'AVAILABLE'
    setAvailabilityStatus(derived)
  }, [quantity, availabilityTouched])

  const handleSubmit = async () => {
    if (!pharmacyId) {
      toast.error(t('pro3.pharm.noPharmacy'))
      return
    }
    if (!medicineId) {
      toast.error(t('pro3.pharm.selectMedicineError'))
      return
    }
    const qty = parseInt(quantity)
    if (Number.isNaN(qty) || qty < 0) {
      toast.error(t('pro3.pharm.invalidQuantity'))
      return
    }
    const mrpNum = parseFloat(mrp)
    const sellNum = parseFloat(sellingPrice || mrp)
    if (Number.isNaN(mrpNum) || mrpNum <= 0) {
      toast.error(t('pro3.pharm.invalidMrp'))
      return
    }
    if (Number.isNaN(sellNum) || sellNum <= 0) {
      toast.error(t('pro3.pharm.invalidSellingPrice'))
      return
    }
    setSubmitting(true)
    try {
      await api.post(`/pharmacies/${pharmacyId}/inventory`, {
        medicineId,
        quantity: qty,
        mrp: Number(toPaise(mrpNum)),
        sellingPrice: Number(toPaise(sellNum)),
        batchNumber: batchNumber || undefined,
        expiryDate: expiryDate || undefined,
        availabilityStatus,
      })
      toast.success(t('pro3.pharm.inventoryAdded'))
      setView('ph-inventory')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!pharmacyId) {
    return <ErrorState message={t('pro3.pharm.noPharmacy')} title={t('pro3.pharm.cannotAddInventory')} />
  }

  return (
    <div className="space-y-4 pb-6 text-sw-ink">
      <button
        onClick={() => setView('ph-inventory')}
        className="inline-flex min-h-12 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest transition-[color,background-color,border-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
      >
        <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
      </button>

      <div>
        <Eyebrow className="text-[13px] font-extrabold">{t('pro3.pharm.inventoryEyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
          {t('phdash.addInventory')} <span className="text-sw-olive">{t('pro3.pharm.addInventoryAccent')}</span>
        </h1>
        <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">{t('pro3.pharm.addInventoryHint')}</p>
      </div>

      {/* Compliance banner */}
      <div className="flex items-start gap-3 rounded-[22px] border border-sw-lime bg-sw-mint p-5 text-sw-forest">
        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-sw-forest" aria-hidden="true" />
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-lg font-bold">
            <Info className="h-5 w-5" aria-hidden />
            {t('pro3.pharm.batchExpiryTitle')}
          </div>
          <p className="text-base leading-relaxed">{t('pro3.pharm.batchExpiryBody')}</p>
        </div>
      </div>

      <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
            <Pill className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
            {t('pro3.pharm.medicineDetails')}
          </CardTitle>
          <CardDescription>{t('pro3.pharm.medicineDetailsHint')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="med-select" className="text-sm font-extrabold text-sw-forest">
              {t('pro3.pharm.medicine')} <span className="text-destructive">*</span>
            </Label>
            {loadingMeds ? (
              <div className="flex items-center gap-2 text-base text-sw-muted py-2">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {t('pro3.pharm.loadingMedicines')}
              </div>
            ) : (
              <Select value={medicineId} onValueChange={setMedicineId}>
                <SelectTrigger id="med-select" className="min-h-14 rounded-full text-base">
                  <SelectValue placeholder={t('pro3.pharm.selectMedicine')} />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {medicines.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      <span className="truncate">{m.name}</span>
                      {m.genericName && <span className="text-sw-muted ms-1 text-sm">({m.genericName})</span>}
                      {m.prescriptionRequired && <span className="ms-1 text-destructive text-sm">Rx</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {selectedMed && (
              <div className="text-sm text-sw-muted">
                {selectedMed.genericName || t('pro3.pharm.noGenericName')} • {selectedMed.manufacturer || t('pro3.pharm.unknownManufacturer')} • {selectedMed.strength || '—'} • {selectedMed.form || '—'} • {selectedMed.packSize || '—'}
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-qty" className="text-sm font-extrabold text-sw-forest">{t('phdash.qty')} <span className="text-destructive">*</span></Label>
              <Input
                id="inv-qty"
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={t('pro3.pharm.qtyExample')} inputMode="numeric" className="tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-mrp" className="text-sm font-extrabold text-sw-forest">{t('phdash.mrp')} (₹) <span className="text-destructive">*</span></Label>
              <Input
                id="inv-mrp"
                type="number"
                min={0}
                step="0.01"
                value={mrp}
                onChange={(e) => setMrp(e.target.value)}
                placeholder={t('pro3.pharm.pricePlaceholder')}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-sell" className="text-sm font-extrabold text-sw-forest">{t('phdash.sellingPrice')} (₹)</Label>
              <Input
                id="inv-sell"
                type="number"
                min={0}
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder={t('pro3.pharm.defaultsToMrp')}
              />
              <p className="text-sm text-sw-muted">
                {sellingPrice ? <Currency amount={Number(toPaise(parseFloat(sellingPrice) || 0))} /> : t('pro3.pharm.defaultsToMrpHint')}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-avail" className="text-sm font-extrabold text-sw-forest">{t('phdash.availability')}</Label>
              <Select value={availabilityStatus} onValueChange={(v) => { setAvailabilityTouched(true); setAvailabilityStatus(v) }}>
                <SelectTrigger id="inv-avail" className="min-h-14 rounded-full text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AVAILABILITY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm text-sw-muted">{t('pro3.pharm.availabilityAutoHint')}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-batch" className="text-sm font-extrabold text-sw-forest">{t('phdash.batch')}</Label>
              <Input
                id="inv-batch"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder={t('pro3.pharm.batchPlaceholder')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-expiry" className="text-sm font-extrabold text-sw-forest">{t('phdash.expiry')}</Label>
              <Input
                id="inv-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </div>
          </div>

          <div className="sticky bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-[22px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] min-[600px]:bottom-6 justify-end">
            <Button variant="outline" onClick={() => setView('ph-inventory')} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <ArrowButton onClick={handleSubmit} disabled={submitting || loadingMeds || !medicineId}>
              {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Save className="h-5 w-5" aria-hidden />}
              {t('pro3.pharm.saveInventory')}
            </ArrowButton>
          </div>
        </CardContent>
      </Card>

      <p className="text-sm text-sw-muted">
        {t('pro3.pharm.catalogMissingHint')}
      </p>
    </div>
  )
}
