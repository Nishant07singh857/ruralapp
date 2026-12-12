// Pharmacy copilot drafts. Pharmacist approves everything; nothing is
// auto-sent and nothing is auto-dispensed. Drafts restate real request /
// inventory / OCR data only.
import { makeDraft, type AiOpsDraft } from './core'
import { ocrConfidence, type OcrOutput } from '@/lib/ai-guard'
import { classifySchedule } from '@/lib/schedule-gate'

export interface OfferReplyInput {
  request: { id?: string; medicineName: string; quantity?: number | null; prescriptionId?: string | null }
  inventory?: {
    quantity: number
    sellingPricePaise?: number | bigint | null
    expiryDate?: string | Date | null
    availabilityStatus?: string | null
  } | null
  pharmacyName?: string | null
  deliveryTime?: string | null
  pickupTime?: string | null
}

export function draftOfferReply(input: OfferReplyInput, now = new Date()): AiOpsDraft {
  const qty = input.request.quantity ?? 1
  const inv = input.inventory ?? null
  const warnings: string[] = []
  let status: 'AVAILABLE' | 'PARTIALLY_AVAILABLE' | 'CAN_SOURCE' | 'NOT_AVAILABLE'
  if (!inv) {
    status = 'CAN_SOURCE'
    warnings.push('No inventory row supplied — draft assumes can-source; pharmacist must check actual stock.')
  } else if (inv.quantity >= qty) status = 'AVAILABLE'
  else if (inv.quantity > 0) status = 'PARTIALLY_AVAILABLE'
  else status = 'CAN_SOURCE'

  const pricePaise = inv?.sellingPricePaise != null ? Number(inv.sellingPricePaise) : null
  const expiry = inv?.expiryDate ? new Date(inv.expiryDate) : null
  if (expiry && expiry.getTime() <= now.getTime()) warnings.push('Inventory batch expiry has passed — do not offer this batch.')
  if (input.request.prescriptionId) warnings.push('Request carries a prescription — verify it before dispensing (schedule gate applies).')
  if (pricePaise == null) warnings.push('No selling price on inventory row — pharmacist must fill the price.')

  const lines = [
    `Namaste, ${input.pharmacyName ?? 'our pharmacy'} se.`,
    status === 'AVAILABLE'
      ? `${input.request.medicineName} (${qty}) available hai.`
      : status === 'PARTIALLY_AVAILABLE'
        ? `${input.request.medicineName} abhi ${inv?.quantity} hi available hai (aapne ${qty} manga tha).`
        : `${input.request.medicineName} abhi stock me nahi hai, hum source karke bata sakte hain.`,
    pricePaise != null ? `Price: ₹${(pricePaise / 100).toFixed(2)}.` : 'Price pharmacist confirm karega.',
    input.deliveryTime ? `Delivery: ${input.deliveryTime}.` : null,
    input.pickupTime ? `Pickup: ${input.pickupTime}.` : null,
    input.request.prescriptionId ? 'Prescription verification ke baad hi medicine di jayegi.' : null,
  ].filter(Boolean)

  const completeness = [inv != null, pricePaise != null, !!input.pharmacyName].filter(Boolean).length / 3
  return makeDraft({
    kind: 'pharmacy.offer-reply',
    confidence: inv ? 0.55 + 0.4 * completeness : 0.45,
    resourceId: input.request.id ?? null,
    sources: ['medicine-request', inv ? 'inventory-row' : 'no-inventory-row'],
    warnings,
    now,
    data: {
      suggestedStatus: status,
      suggestedQuantity: inv ? Math.min(inv.quantity, qty) : null,
      suggestedPricePaise: pricePaise,
      draftMessage: lines.join(' '),
      pharmacistMustApprove: true,
    },
  })
}

export interface StockRow {
  medicineId?: string
  medicineName: string
  quantity: number
  expiryDate?: string | Date | null
  batchNumber?: string | null
  sold30d?: number | null
}

export function stockExpiryAlerts(rows: StockRow[], now = new Date()): AiOpsDraft {
  const alerts = rows.flatMap((r) => {
    const out: Array<Record<string, unknown>> = []
    const expiry = r.expiryDate ? new Date(r.expiryDate) : null
    const daysToExpiry = expiry ? Math.floor((expiry.getTime() - now.getTime()) / 86400000) : null
    if (daysToExpiry != null && daysToExpiry < 0) {
      out.push({ type: 'EXPIRED', severity: 'critical', medicineName: r.medicineName, batchNumber: r.batchNumber ?? null, quantity: r.quantity, daysToExpiry, action: 'Quarantine batch; do not dispense. Pharmacist verifies physically.' })
    } else if (daysToExpiry != null && daysToExpiry <= 30 && r.quantity > 0) {
      out.push({ type: 'EXPIRING_SOON', severity: daysToExpiry <= 7 ? 'high' : 'medium', medicineName: r.medicineName, batchNumber: r.batchNumber ?? null, quantity: r.quantity, daysToExpiry, action: 'FEFO: sell/return before expiry; pharmacist decides.' })
    }
    if (r.quantity <= 0) {
      out.push({ type: 'OUT_OF_STOCK', severity: 'high', medicineName: r.medicineName, quantity: 0, action: 'Restock or mark can-source; pharmacist decides.' })
    } else if (r.sold30d != null && r.sold30d > 0) {
      const daysOfStock = Math.floor(r.quantity / (r.sold30d / 30))
      if (daysOfStock <= 7) out.push({ type: 'LOW_STOCK', severity: daysOfStock <= 3 ? 'high' : 'medium', medicineName: r.medicineName, quantity: r.quantity, daysOfStock, action: 'Restock soon based on last-30-day sales.' })
    } else if (r.quantity <= 5) {
      out.push({ type: 'LOW_STOCK', severity: 'medium', medicineName: r.medicineName, quantity: r.quantity, action: 'Low quantity (no sales history supplied).' })
    }
    if (!expiry && r.quantity > 0) {
      out.push({ type: 'EXPIRY_MISSING', severity: 'medium', medicineName: r.medicineName, quantity: r.quantity, action: 'Expiry date missing in inventory — pharmacist records it from the batch.' })
    }
    return out
  })
  const order = { critical: 0, high: 1, medium: 2 } as Record<string, number>
  alerts.sort((a, b) => (order[String(a.severity)] ?? 9) - (order[String(b.severity)] ?? 9))
  return makeDraft({
    kind: 'pharmacy.stock-expiry-alerts',
    confidence: rows.length ? 0.9 : 0.4,
    sources: [`inventory-rows:${rows.length}`],
    warnings: rows.length ? [] : ['No inventory rows supplied.'],
    now,
    data: { alerts, alertCount: alerts.length },
  })
}

/** OCR assist: structures existing OCR output for pharmacist verification.
 *  Never dispenses; schedule flags come from catalogue classification. */
export function rxOcrAssistDraft(ocr: OcrOutput, opts: { prescriptionId?: string; schedules?: Record<string, string | null> } = {}, now = new Date()): AiOpsDraft {
  const confidence = ocrConfidence(ocr)
  const warnings = ['Pharmacist must verify every field against the prescription image before dispensing.']
  const items = ocr.medicines.map((m) => {
    const schedule = classifySchedule({ schedule: opts.schedules?.[m.medicineName] ?? null, prescriptionRequired: null })
    if (schedule === 'X') warnings.push(`${m.medicineName}: Schedule X — never dispensed online.`)
    if (schedule === 'H' || schedule === 'H1') warnings.push(`${m.medicineName}: Schedule ${schedule} — verified prescription + register entry required.`)
    const missing = ['strength', 'dosage', 'frequency', 'duration'].filter((k) => !(m as Record<string, unknown>)[k])
    return { ...m, scheduleClass: schedule, missingFields: missing, pharmacistVerified: false }
  })
  if (!ocr.doctorName) warnings.push('Doctor name not read by OCR.')
  if (!ocr.issuedAt) warnings.push('Prescription date not read by OCR — check validity manually.')
  return makeDraft({
    kind: 'pharmacy.rx-ocr-assist',
    confidence,
    resourceId: opts.prescriptionId ?? null,
    sources: ['prescription-ocr-output'],
    warnings,
    now,
    data: {
      doctorName: ocr.doctorName, patientName: ocr.patientName, issuedAt: ocr.issuedAt,
      items, autoDispense: false, pharmacistMustVerify: true,
    },
  })
}
