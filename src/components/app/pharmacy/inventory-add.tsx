'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { formatINR, toPaise, paiseToRupees } from '@/lib/money'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  ArrowLeft, Loader2, Save, PlusCircle, Info, Pill, ShieldCheck,
} from 'lucide-react'
import {
  LoadingState, ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'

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
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'LIMITED', label: 'Limited' },
  { value: 'OUT_OF_STOCK', label: 'Out of stock' },
  { value: 'CAN_SOURCE', label: 'Can source' },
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
      toast.error('No pharmacy linked to your account')
      return
    }
    if (!medicineId) {
      toast.error('Please select a medicine')
      return
    }
    const qty = parseInt(quantity)
    if (Number.isNaN(qty) || qty < 0) {
      toast.error('Invalid quantity')
      return
    }
    const mrpNum = parseFloat(mrp)
    const sellNum = parseFloat(sellingPrice || mrp)
    if (Number.isNaN(mrpNum) || mrpNum <= 0) {
      toast.error('Invalid MRP')
      return
    }
    if (Number.isNaN(sellNum) || sellNum <= 0) {
      toast.error('Invalid selling price')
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
      toast.success('Inventory added successfully')
      setView('ph-inventory')
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSubmitting(false)
    }
  }

  if (!pharmacyId) {
    return <ErrorState message="No pharmacy linked to your account" title="Cannot add inventory" />
  }

  return (
    <div className="space-y-4 pb-4">
      <button
        onClick={() => setView('ph-inventory')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
      >
        <ArrowLeft className="h-4 w-4" /> {t('common.back')}
      </button>

      <div>
        <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
          <PlusCircle className="h-5 w-5 text-primary" />
          {t('phdash.addInventory')}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Add a new medicine to your stock or update an existing one. PharmacyId: <span className="font-mono text-xs">{pharmacyId.slice(-8)}</span>
        </p>
      </div>

      {/* Compliance banner */}
      <div className="rounded-lg border border-border bg-secondary p-3 flex items-start gap-3 text-warning">
        <ShieldCheck className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-medium text-sm flex items-center gap-1">
            <Info className="h-3.5 w-3.5" />
            Batch & expiry tracking
          </div>
          <p className="text-xs leading-relaxed">
            Accurate batch numbers and expiry dates are required for pharmacy compliance. Patients rely on
            this info to verify freshness. Expired stock is auto-flagged and should be removed from sale immediately.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <Pill className="h-4 w-4 text-primary" />
            Medicine details
          </CardTitle>
          <CardDescription>Select a medicine from the master catalog. If it&apos;s missing, ask an admin to add it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="med-select">
              Medicine <span className="text-destructive">*</span>
            </Label>
            {loadingMeds ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading medicines…
              </div>
            ) : (
              <Select value={medicineId} onValueChange={setMedicineId}>
                <SelectTrigger id="med-select">
                  <SelectValue placeholder="Select a medicine…" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {medicines.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      <span className="truncate">{m.name}</span>
                      {m.genericName && <span className="text-muted-foreground ml-1 text-xs">({m.genericName})</span>}
                      {m.prescriptionRequired && <span className="ml-1 text-destructive text-xs">Rx</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {selectedMed && (
              <div className="text-[13px] text-muted-foreground">
                {selectedMed.genericName || 'No generic name'} • {selectedMed.manufacturer || 'Unknown manufacturer'} • {selectedMed.strength || '—'} • {selectedMed.form || '—'} • {selectedMed.packSize || '—'}
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-qty">{t('phdash.qty')} <span className="text-destructive">*</span></Label>
              <Input
                id="inv-qty"
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 50"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-mrp">{t('phdash.mrp')} (₹) <span className="text-destructive">*</span></Label>
              <Input
                id="inv-mrp"
                type="number"
                min={0}
                step="0.01"
                value={mrp}
                onChange={(e) => setMrp(e.target.value)}
                placeholder="e.g. 120.00"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-sell">{t('phdash.sellingPrice')} (₹)</Label>
              <Input
                id="inv-sell"
                type="number"
                min={0}
                step="0.01"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                placeholder="Defaults to MRP"
              />
              <p className="text-[13px] text-muted-foreground">
                {sellingPrice ? <Currency amount={Number(toPaise(parseFloat(sellingPrice) || 0))} /> : 'Defaults to MRP if blank.'}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-avail">{t('phdash.availability')}</Label>
              <Select value={availabilityStatus} onValueChange={(v) => { setAvailabilityTouched(true); setAvailabilityStatus(v) }}>
                <SelectTrigger id="inv-avail">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AVAILABILITY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[13px] text-muted-foreground">Auto-derived from quantity unless you override.</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="inv-batch">{t('phdash.batch')}</Label>
              <Input
                id="inv-batch"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g. SW2401A"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-expiry">{t('phdash.expiry')}</Label>
              <Input
                id="inv-expiry"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setView('ph-inventory')} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button onClick={handleSubmit} disabled={submitting || loadingMeds || !medicineId}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save inventory
            </Button>
          </div>
        </CardContent>
      </Card>

      <p className="text-[13px] text-muted-foreground">
        If the medicine you need isn&apos;t in the catalog, ask an admin to add it via the Medicines admin tool.
      </p>
    </div>
  )
}
