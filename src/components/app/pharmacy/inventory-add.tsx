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
  Loader2, Save, Info, Pill, ShieldCheck,
} from 'lucide-react'
import {
  ErrorState, Currency,
} from '@/components/app/common/states'
import { toast } from 'sonner'
import { formatINR } from '@/lib/money'
import { PanelHead, SectionCard, Segmented, SkeletonRows, StockBar, durationLabel, rise } from './ui'
import { ArrowButton } from '@/components/design/arrow-button'
import { friendlyError } from '@/lib/friendly-error'
import { BackButton } from '@/components/design/back-button'
import { clearDraft, loadDraft, saveDraft, useInFlightGuard } from './pharmacy-utils'

interface InventoryDraft {
  medicineId: string; medQuery: string; quantity: string; mrp: string
  sellingPrice: string; batchNumber: string; expiryDate: string
  availabilityStatus: string
}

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
  const [medQuery, setMedQuery] = React.useState('')
  const [formError, setFormError] = React.useState<string | null>(null)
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
  const [draftRestored, setDraftRestored] = React.useState(false)
  const guard = useInFlightGuard()
  const draftKey = pharmacyId ? `inventory-add:${pharmacyId}` : null

  // Draft autosave (localStorage, pharmacy-scoped; stock data, no
  // patient info). Refresh mid-form restores entries; a successful
  // save clears the draft.
  const draftLoaded = React.useRef(false)
  const lastAutofillId = React.useRef('')
  React.useEffect(() => {
    if (!draftKey || draftLoaded.current) return
    draftLoaded.current = true
    const draft = loadDraft<InventoryDraft>('local', draftKey, 7 * 24 * 60 * 60 * 1000)
    if (!draft || (!draft.medicineId && !draft.batchNumber && !draft.mrp)) return
    setMedicineId(draft.medicineId || ''); setMedQuery(draft.medQuery || '')
    setQuantity(draft.quantity || '10'); setMrp(draft.mrp || '')
    setSellingPrice(draft.sellingPrice || ''); setBatchNumber(draft.batchNumber || '')
    setExpiryDate(draft.expiryDate || '')
    if (draft.availabilityStatus) { setAvailabilityStatus(draft.availabilityStatus); setAvailabilityTouched(true) }
    // Restored prices must not be overwritten by catalogue autofill.
    lastAutofillId.current = draft.medicineId || ''
    setDraftRestored(true)
  }, [draftKey])
  React.useEffect(() => {
    if (!draftKey || !draftLoaded.current) return
    if (!medicineId && !batchNumber && !mrp && !sellingPrice && !expiryDate) {
      clearDraft('local', draftKey); return
    }
    saveDraft<InventoryDraft>('local', draftKey, {
      medicineId, medQuery, quantity, mrp, sellingPrice, batchNumber, expiryDate, availabilityStatus,
    })
  }, [draftKey, medicineId, medQuery, quantity, mrp, sellingPrice, batchNumber, expiryDate, availabilityStatus])

  // Search the FULL catalogue server-side (not just the first 200).
  React.useEffect(() => {
    let active = true
    const q = medQuery.trim()
    const timer = setTimeout(() => {
      setLoadingMeds(true)
      api.get<{ items: Medicine[] }>(`/medicines?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`)
        .then((data) => { if (active) setMedicines(data.items || []) })
        .catch((e: any) => { if (active) setFormError(friendlyError(e)) })
        .finally(() => { if (active) setLoadingMeds(false) })
    }, q ? 300 : 0)
    return () => { active = false; clearTimeout(timer) }
  }, [medQuery])

  // Auto-fill MRP from selected medicine
  const [selectedMedCache, setSelectedMedCache] = React.useState<Medicine | null>(null)
  const selectedMed = medicines.find((m) => m.id === medicineId) || (selectedMedCache?.id === medicineId ? selectedMedCache : undefined)
  // New medicine selected: always refresh price from THAT medicine
  // (previous medicine's price must never carry over).
  React.useEffect(() => {
    if (selectedMed?.mrp && lastAutofillId.current !== selectedMed.id) {
      lastAutofillId.current = selectedMed.id
      setMrp(String(paiseToRupees(selectedMed.mrp)))
      setSellingPrice(String(paiseToRupees(selectedMed.mrp)))
    }
  }, [selectedMed])

  // Auto-derive availability from quantity if user didn't explicitly choose
  React.useEffect(() => {
    if (availabilityTouched) return
    const qty = parseInt(quantity) || 0
    const derived = qty === 0 ? 'OUT_OF_STOCK' : qty <= 5 ? 'LIMITED' : 'AVAILABLE'
    setAvailabilityStatus(derived)
  }, [quantity, availabilityTouched])

  const handleSubmit = async () => {
    if (!guard.acquire('inventory-add')) return
    try { await submitOnce() } finally { guard.release('inventory-add') }
  }

  const submitOnce = async () => {
    const fail = (msg: string, id?: string) => { setFormError(msg); if (id) document.getElementById(id)?.focus() }
    if (!pharmacyId) { fail(t('pro3.pharm.noPharmacy')); return }
    if (!medicineId) { fail(t('pro3.pharm.selectMedicineError'), 'med-search'); return }
    if (!/^\d+$/.test(quantity.trim())) { fail(t('fix3.qtyWhole'), 'inv-qty'); return }
    const qty = parseInt(quantity, 10)
    const mrpNum = parseFloat(mrp)
    const sellNum = parseFloat(sellingPrice || mrp)
    if (qty > 100000) { fail(t('fix3.qtyWhole'), 'inv-qty'); return }
    if (Number.isNaN(mrpNum) || mrpNum <= 0 || mrpNum > 100000) { fail(t('pro3.pharm.invalidMrp'), 'inv-mrp'); return }
    if (Number.isNaN(sellNum) || sellNum <= 0) { fail(t('pro3.pharm.invalidSellingPrice'), 'inv-sell'); return }
    if (sellNum > mrpNum) { fail(t('fix3.sellAboveMrp'), 'inv-sell'); return }
    if (expiryDate && new Date(expiryDate + 'T23:59:59').getTime() < Date.now()) {
      fail(t('fix3.expiryPast'), 'inv-expiry'); return
    }
    setFormError(null)
    setSubmitting(true)
    try {
      await api.post(`/pharmacies/${pharmacyId}/inventory`, {
        medicineId,
        quantity: qty,
        mrp: Number(toPaise(mrpNum)),
        sellingPrice: Number(toPaise(sellNum)),
        batchNumber: batchNumber.trim() || undefined,
        expiryDate: expiryDate || undefined,
        availabilityStatus: qty === 0 ? 'OUT_OF_STOCK' : availabilityStatus,
      })
      if (draftKey) clearDraft('local', draftKey)
      toast.success(t('pro3.pharm.inventoryAdded'))
      setView('ph-inventory')
    } catch (e: any) {
      setFormError(friendlyError(e))
    } finally {
      setSubmitting(false)
    }
  }

  if (!pharmacyId) {
    return <ErrorState message={t('pro3.pharm.noPharmacy')} title={t('pro3.pharm.cannotAddInventory')} />
  }

  return (
    <div className="ph-sec min-w-0 space-y-6 pb-28 text-sw-ink min-[600px]:pb-6">
      <BackButton onClick={() => setView('ph-inventory')}>{t('common.back')}</BackButton>

      <PanelHead
        eyebrow={t('pro3.pharm.inventoryEyebrow')}
        title={t('phdash.addInventory')}
        accent={t('pro3.pharm.addInventoryAccent')}
        sub={t('pro3.pharm.addInventoryHint')}
      />

      {draftRestored && (
        <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-full bg-sw-sage px-4 py-2 text-sm font-semibold text-sw-forest dark:bg-white/10 dark:text-sw-cream">
          <span>{t('pharmv8.draftRestored')}</span>
          <button
            type="button"
            className="ph-hit-link shrink-0 rounded-full font-bold underline underline-offset-2 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
            onClick={() => {
              if (draftKey) clearDraft('local', draftKey)
              setDraftRestored(false); setMedicineId(''); setMedQuery(''); setQuantity('10')
              setMrp(''); setSellingPrice(''); setBatchNumber(''); setExpiryDate('')
              setAvailabilityTouched(false); lastAutofillId.current = ''
            }}
          >
            {t('pharmv8.clearDraft')}
          </button>
        </p>
      )}

      {/* Compliance banner */}
      <div className="ph-rowcard flex items-start gap-2 rounded-[20px] border border-sw-lime bg-sw-mint p-5 text-sw-forest">
        <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-sw-forest" aria-hidden="true" />
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-lg font-semibold">
            <Info className="h-5 w-5" aria-hidden />
            {t('pro3.pharm.batchExpiryTitle')}
          </div>
          <p className="ph-desc">{t('pro3.pharm.batchExpiryBody')}</p>
        </div>
      </div>

      <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]">
        <CardHeader className="pb-2">
          <CardTitle className="text-xl font-bold tracking-[-0.02em] text-sw-forest flex items-center gap-2">
            <Pill className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
            {t('pro3.pharm.medicineDetails')}
          </CardTitle>
          <CardDescription>{t('pro3.pharm.medicineDetailsHint')}</CardDescription>
        </CardHeader>
        <CardContent className="min-w-0 space-y-6">
          <div className="space-y-1.5">
            <Label htmlFor="med-select" className="text-base font-bold text-sw-forest">
              {t('pro3.pharm.medicine')} <span className="text-destructive">*</span>
            </Label>
            <Input
              id="med-search"
              type="search"
              value={medQuery}
              onChange={(e) => setMedQuery(e.target.value)}
              placeholder={t('fix3.searchMedicine')}
              aria-label={t('fix3.searchMedicine')}
              enterKeyHint="search"
              className="min-h-14 rounded-full px-5 text-base"
            />
            {loadingMeds ? (
              <SkeletonRows label={t('pro3.pharm.loadingMedicines')} rows={1} />
            ) : medicines.length === 0 ? (
              <p className="ph-desc rounded-[20px] bg-sw-sage px-3 py-2">{t('fix3.noMedicineFound')}</p>
            ) : (
              <Select value={medicineId} onValueChange={(v) => { setMedicineId(v); setSelectedMedCache(medicines.find((m) => m.id === v) || null); setFormError(null) }}>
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

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-qty" className="text-base font-bold text-sw-forest">{t('phdash.qty')} <span className="text-destructive">*</span></Label>
              <Input
                id="inv-qty"
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder={t('pro3.pharm.qtyExample')} inputMode="numeric" className="min-h-14 rounded-full bg-sw-card px-5 text-base tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-mrp" className="text-base font-bold text-sw-forest">{t('phdash.mrp')} (₹) <span className="text-destructive">*</span></Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base"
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

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-sell" className="text-base font-bold text-sw-forest">{t('phdash.sellingPrice')} (₹)</Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base"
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
              <p className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink text-base font-bold text-sw-forest">{t('phdash.availability')}</p>
              <Segmented
                ariaLabel={t('phdash.availability')}
                value={availabilityStatus}
                onChange={(v) => { setAvailabilityTouched(true); setAvailabilityStatus(v) }}
                options={AVAILABILITY_OPTIONS.map((o) => ({ value: o.value, label: t(o.label) }))}
              />
              <p className="text-sm text-sw-muted">{t('pro3.pharm.availabilityAutoHint')}</p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inv-batch" className="text-base font-bold text-sw-forest">{t('phdash.batch')}</Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base"
                id="inv-batch"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder={t('pro3.pharm.batchPlaceholder')}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-expiry" className="text-base font-bold text-sw-forest">{t('phdash.expiry')}</Label>
              <Input className="min-h-14 rounded-full bg-sw-card px-5 text-base"
                id="inv-expiry"
                type="date"
                min={new Date().toISOString().slice(0, 10)}
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </div>
          </div>

          {selectedMed && (() => {
            const qty = Math.max(0, parseInt(quantity) || 0)
            const mrpNum = parseFloat(mrp) || 0
            const sellNum = parseFloat(sellingPrice || mrp) || 0
            const offPct = mrpNum > 0 && sellNum > 0 && sellNum < mrpNum
              ? Math.round(((mrpNum - sellNum) / mrpNum) * 100)
              : 0
            const expiryDays = expiryDate
              ? Math.floor((new Date(expiryDate).getTime() - Date.now()) / 86400000)
              : null
            return (
              <div {...rise(0)}>
                <SectionCard title={t('pharmv6.inventoryAdd.preview')} eyebrow={t('pro3.pharm.medicineDetails')} tone="mint">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-lg font-semibold text-sw-forest">
                        <Pill className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
                        <span className="min-w-0 break-words">{selectedMed.name}</span>
                        {selectedMed.prescriptionRequired && (
                          <span className="rounded-full border border-destructive/40 bg-destructive/10 px-3 py-1 text-sm font-bold text-destructive">Rx</span>
                        )}
                      </p>
                      <p className="mt-1 text-sm text-sw-muted">
                        {batchNumber ? `${t('pro3.pharm.batchLabel', { batch: batchNumber })} · ` : ''}
                        {expiryDays != null
                          ? t('pharmv6.inventoryAdd.expiryIn', { age: durationLabel(t, expiryDays * 24 * 60) })
                          : t('phdash.expiry')}
                      </p>
                    </div>
                    <div className="text-end">
                      <p className="text-[28px] font-bold leading-[1.15] tabular-nums text-sw-forest">
                        {sellNum > 0 ? formatINR(Number(toPaise(sellNum))) : '—'}
                      </p>
                      {offPct > 0 && (
                        <p className="text-sm font-bold text-sw-olive">{t('pharmv6.inventoryAdd.offMrp', { n: offPct })}</p>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <StockBar quantity={qty} label={t('pro3.pharm.leftCount', { n: qty })} />
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-sw-forest">
                      {t('pro3.pharm.leftCount', { n: qty })}
                    </span>
                  </div>
                </SectionCard>
              </div>
            )
          })()}

          {formError && (
            <p role="alert" className="rounded-[20px] border border-destructive/40 bg-destructive/10 px-4 py-3 text-base font-bold text-destructive">{formError}</p>
          )}
          <div className="ph-actionbar relative z-0 flex flex-wrap items-center gap-2 rounded-[20px] border border-sw-hairline bg-sw-card/95 p-3 shadow-[0_16px_40px_-16px_rgb(11_61_42/0.35)] justify-end">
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
