// Schedule H / H1 / X gate — pure helpers, no DB import (unit-testable).
//
// Indian Drugs & Cosmetics Rules schedules, as stored in the free-text
// Medicine.schedule column ('H' | 'H1' | 'Schedule X' | 'OTC' | null):
//   X   — must NEVER be sold online. Blocked unconditionally.
//   H1  — prescription required, dispensing register entry required.
//   H   — prescription required.
//   OTC — no prescription needed.
//
// FAIL-CLOSED classification (security fix, report §9 item 11): a medicine
// is OTC only when the catalogue PROVES it — an explicit OTC/GSL/NONE label
// AND prescriptionRequired === false. An unknown/blank/typo schedule label,
// a missing/null prescriptionRequired flag, or a label/flag contradiction
// (OTC label + Rx-required) is treated as Schedule H. A catalogue typo can
// therefore never silently drop the prescription gate; the worst case is a
// pharmacist-approval (PENDING) order, never an ungated dispense.
//
// VERIFIED-prescription binding: a verified Rx auto-approves H/H1 items
// only when it is bound to THIS patient, covers EVERY gated medicine
// (by name or salt/generic), in at least the ordered quantity, and is
// unexpired. Any mismatch or unproven binding -> PENDING (pharmacist of
// the fulfilling pharmacy must approve via PATCH /orders/[id]/gate).
// Callers that cannot supply the binding data (patientId, item
// quantities, Rx items) get PENDING, never APPROVED.
//
// Gate flow: an order containing H/H1 items without a bound verified
// prescription is still created, but with gateStatus=PENDING; it cannot
// be confirmed/dispensed until a pharmacist approves it. Schedule X
// orders are rejected outright at creation and never persisted.

export type ScheduleClass = 'X' | 'H1' | 'H' | 'OTC'

export type GateStatus = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED'

export interface SchedulableMedicine {
  id?: string | null
  schedule?: string | null
  prescriptionRequired?: boolean | null
  name?: string | null
  medicineName?: string | null
  genericName?: string | null
  composition?: string | null
}

export interface GateItem extends SchedulableMedicine {
  medicine?: SchedulableMedicine | null
  medicineId?: string | null
  /** Ordered quantity; required to prove the Rx covers the order. */
  quantity?: number | null
}

export interface GatePrescriptionItem {
  medicineName: string
  quantity?: number | null
  medicineId?: string | null
  genericName?: string | null
  composition?: string | null
  strength?: string | null
}

export interface GatePrescription {
  patientId?: string | null
  verificationStatus?: string | null
  status?: string | null
  issuedAt?: Date | string | null
  verifiedAt?: Date | string | null
  expiresAt?: Date | string | null
  validUntil?: Date | string | null
  items?: GatePrescriptionItem[] | null
}

export interface GateDecision {
  gateStatus: GateStatus
  /** Human-readable reason; null when no gate applies. */
  reason: string | null
  /** Highest schedule class present in the items. */
  highestSchedule: ScheduleClass
  /** Names of items that triggered the gate (X or H/H1). */
  gatedItems: string[]
  /** Why a verified Rx did not auto-approve (binding failures); [] if N/A. */
  bindingFailures: string[]
}

/**
 * Platform policy (not a legal claim): a prescription with no explicit
 * expiry date is treated as usable for auto-approval for this many days
 * from issue (or, when the issue date was not captured, from pharmacist
 * verification). Older/unproven -> PENDING for pharmacist judgement,
 * never auto-approved and never hard-rejected on age alone.
 */
export const RX_AUTO_APPROVAL_MAX_AGE_DAYS = 180

function normalisedSchedule(raw: string | null | undefined): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/^SCHEDULE[\s-]*/, '')
    .replace(/[\s-]/g, '')
}

/**
 * Classify one medicine. Accepts a medicine-like object or a raw schedule
 * string. Object form is a catalogue row: OTC requires BOTH an explicit
 * OTC/GSL/NONE label and prescriptionRequired === false — unknown/blank
 * label or a null/missing/true flag fails closed to H. Raw-string form is
 * a pure label assertion by the caller (no flag exists to check), so a
 * known OTC label is OTC and anything unknown/blank fails closed to H.
 */
export function classifySchedule(
  medicine: SchedulableMedicine | string | null | undefined,
): ScheduleClass {
  const raw = typeof medicine === 'string' ? medicine : medicine?.schedule
  const normalised = normalisedSchedule(raw)
  if (normalised === 'X') return 'X'
  if (normalised === 'H1') return 'H1'
  if (normalised === 'H') return 'H'
  if (normalised === 'OTC' || normalised === 'GSL' || normalised === 'NONE') {
    if (typeof medicine === 'string') return 'OTC'
    // Catalogue row: the Rx flag must also prove OTC. true = contradiction,
    // null/missing = unproven — both fail closed.
    return medicine?.prescriptionRequired === false ? 'OTC' : 'H'
  }
  // Unknown/blank/typo label: fail closed regardless of the flag.
  return 'H'
}

/** True only when the catalogue proves no prescription is required. */
export function isProvenOtc(medicine: SchedulableMedicine | string | null | undefined): boolean {
  return classifySchedule(medicine) === 'OTC'
}

const RANK: Record<ScheduleClass, number> = { OTC: 0, H: 1, H1: 2, X: 3 }

// --- Prescription binding ---------------------------------------------------

const FORM_WORDS = new Set([
  'tablet', 'tablets', 'tab', 'capsule', 'capsules', 'cap', 'syrup', 'suspension',
  'injection', 'inj', 'drops', 'cream', 'ointment', 'gel', 'lotion', 'powder',
  'solution', 'spray', 'inhaler', 'strip', 'bottle', 'pack', 'oral', 'ip', 'bp',
  'usp', 'er', 'sr', 'xl', 'mr', 'od', 'bd', 'tds', 'mg', 'mcg', 'ml', 'gm', 'g',
  'iu', 'w', 'v',
])

/** Normalised name tokens with strength/form noise removed. */
export function medicineNameTokens(name: string | null | undefined): string[] {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && t !== '+' && !/^\d/.test(t) && !FORM_WORDS.has(t))
}

/** Salt set from a generic/composition string ("Amoxicillin + Clavulanate"). */
export function saltTokens(value: string | null | undefined): string[] {
  if (!value) return []
  return value
    .split(/[+/,&]/)
    .flatMap((part) => medicineNameTokens(part))
    .filter((t) => t.length >= 3)
}

function tokensEqual(a: string[], b: string[]): boolean {
  return a.length > 0 && a.length === b.length && a.every((t, i) => t === b[i])
}

function tokenSetEqual(a: string[], b: string[]): boolean {
  if (!a.length || a.length !== b.length) return false
  const set = new Set(b)
  return a.every((t) => set.has(t))
}

/**
 * Does a prescription line cover an ordered medicine? Match by catalogue
 * id, exact normalised name, or exact salt/generic set. Substring/fuzzy
 * matching is deliberately NOT used: "Paracetamol" must not be covered by
 * a "Paracetamol + Caffeine" line or vice versa.
 */
export function prescriptionItemCovers(
  rxItem: GatePrescriptionItem,
  med: SchedulableMedicine,
  medicineId?: string | null,
): boolean {
  const orderedId = medicineId || med.id || null
  if (orderedId && rxItem.medicineId && rxItem.medicineId === orderedId) return true

  const rxName = medicineNameTokens(rxItem.medicineName)
  const medName = medicineNameTokens(med.name || med.medicineName)
  if (tokensEqual(rxName, medName)) return true

  const medSalts = saltTokens(med.genericName) .length
    ? saltTokens(med.genericName)
    : saltTokens(med.composition)
  if (!medSalts.length) return false
  const rxSalts = saltTokens(rxItem.genericName).length
    ? saltTokens(rxItem.genericName)
    : saltTokens(rxItem.composition)
  if (rxSalts.length) return tokenSetEqual(medSalts, rxSalts)
  // Rx line written by salt name ("Amoxicillin 500mg"): its name tokens
  // must be exactly the medicine's salt set.
  return tokenSetEqual(medSalts, rxName)
}

function toTime(value: Date | string | null | undefined): number | null {
  if (!value) return null
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime()
  return Number.isFinite(t) ? t : null
}

/** Expiry proof for auto-approval. Returns a failure reason or null. */
export function prescriptionExpiryFailure(
  rx: GatePrescription,
  now: Date = new Date(),
  maxAgeDays: number = RX_AUTO_APPROVAL_MAX_AGE_DAYS,
): string | null {
  if ((rx.status || '').toUpperCase() === 'EXPIRED') return 'prescription is marked EXPIRED'
  const explicitExpiry = toTime(rx.expiresAt) ?? toTime(rx.validUntil)
  if (explicitExpiry != null) {
    return explicitExpiry > now.getTime() ? null : 'prescription has expired'
  }
  const issued = toTime(rx.issuedAt)
  const anchor = issued ?? toTime(rx.verifiedAt)
  if (anchor == null) return 'prescription issue/expiry date is not recorded'
  if (anchor > now.getTime()) return 'prescription issue date is in the future'
  const ageDays = (now.getTime() - anchor) / 86_400_000
  if (ageDays > maxAgeDays) {
    return `prescription is older than ${maxAgeDays} days (pharmacist must re-check validity)`
  }
  return null
}

export interface EvaluateGateOptions {
  /** Patient the order belongs to; required to prove Rx ownership. */
  patientId?: string | null
  now?: Date
  rxMaxAgeDays?: number
}

/**
 * Binding failures for auto-approval of the gated items by this Rx.
 * Empty array = bound verified prescription may auto-approve.
 */
export function prescriptionBindingFailures(
  gated: { med: SchedulableMedicine; medicineId?: string | null; quantity?: number | null; name: string }[],
  prescription: GatePrescription | null | undefined,
  opts: EvaluateGateOptions = {},
): string[] {
  const failures: string[] = []
  if (!prescription) return ['no prescription attached']
  if (!isVerifiedPrescription(prescription)) {
    failures.push('prescription is not VERIFIED')
  }
  if (!opts.patientId) {
    failures.push('order patient not supplied to the gate (Rx ownership unproven)')
  } else if (!prescription.patientId || prescription.patientId !== opts.patientId) {
    failures.push('prescription belongs to a different patient')
  }
  const expiryFailure = prescriptionExpiryFailure(
    prescription,
    opts.now ?? new Date(),
    opts.rxMaxAgeDays ?? RX_AUTO_APPROVAL_MAX_AGE_DAYS,
  )
  if (expiryFailure) failures.push(expiryFailure)

  const rxItems = prescription.items ?? []
  if (!rxItems.length) {
    failures.push('prescription has no medicine lines to bind against')
    return failures
  }
  // Aggregate ordered quantity per matched Rx line so duplicate order
  // lines cannot each pass against the same prescribed quantity.
  const claimed = new Map<number, number>()
  const gatedEntries: { name: string; idx: number; qty: number }[] = []
  for (const item of gated) {
    const idx = rxItems.findIndex((rxItem) => prescriptionItemCovers(rxItem, item.med, item.medicineId))
    if (idx === -1) {
      failures.push(`"${item.name}" is not on the prescription`)
      continue
    }
    const qty = item.quantity
    if (qty == null || !Number.isInteger(qty) || qty < 1) {
      failures.push(`ordered quantity for "${item.name}" is not recorded`)
      continue
    }
    const prescribed = rxItems[idx].quantity
    if (prescribed == null || !Number.isInteger(prescribed) || prescribed < 1) {
      failures.push(`prescribed quantity for "${item.name}" is not recorded`)
      continue
    }
    const total = (claimed.get(idx) ?? 0) + qty
    claimed.set(idx, total)
    if (total > prescribed) {
      failures.push(
        `ordered quantity ${total} for "${item.name}" exceeds prescribed quantity ${prescribed}`,
      )
    }
  }
  return failures
}

/**
 * Evaluate the dispensing gate for a set of order items.
 *
 * - Any Schedule X item  -> REJECTED (blocked always; caller must refuse
 *   the order, a verified prescription does not unblock X online sales).
 * - Any H/H1 item + VERIFIED prescription BOUND to patient + medicine +
 *   quantity + expiry -> APPROVED.
 * - Any H/H1 item otherwise -> PENDING (order may be created but not
 *   confirmed/dispensed until a pharmacist approves).
 * - Otherwise (every item proven OTC) -> NOT_REQUIRED.
 */
export function evaluateGate(
  items: GateItem[],
  prescription: GatePrescription | null | undefined,
  opts: EvaluateGateOptions = {},
): GateDecision {
  let highest: ScheduleClass = 'OTC'
  const gatedItems: string[] = []
  const gated: { med: SchedulableMedicine; medicineId?: string | null; quantity?: number | null; name: string }[] = []
  for (const item of items || []) {
    const med = item?.medicine ?? item
    const cls = classifySchedule(med)
    if (RANK[cls] > RANK[highest]) highest = cls
    if (cls !== 'OTC') {
      const name = med?.name || med?.medicineName || item?.medicineName || 'medicine'
      gatedItems.push(name)
      gated.push({
        med: { ...med, name: med?.name ?? item?.medicineName ?? null },
        medicineId: item?.medicineId ?? med?.id ?? null,
        quantity: item?.quantity ?? null,
        name,
      })
    }
  }

  if (highest === 'X') {
    return {
      gateStatus: 'REJECTED',
      reason: `Schedule X medicine (${gatedItems.join(', ')}) cannot be sold online`,
      highestSchedule: highest,
      gatedItems,
      bindingFailures: [],
    }
  }
  if (highest === 'H' || highest === 'H1') {
    const bindingFailures = prescriptionBindingFailures(gated, prescription, opts)
    if (bindingFailures.length === 0) {
      return {
        gateStatus: 'APPROVED',
        reason: `Schedule ${highest} items covered by a verified prescription bound to this patient, medicine, quantity and validity`,
        highestSchedule: highest,
        gatedItems,
        bindingFailures,
      }
    }
    return {
      gateStatus: 'PENDING',
      reason:
        `Schedule ${highest} items (${gatedItems.join(', ')}) require a bound verified prescription and pharmacist approval before dispensing: ` +
        bindingFailures.join('; '),
      highestSchedule: highest,
      gatedItems,
      bindingFailures,
    }
  }
  return { gateStatus: 'NOT_REQUIRED', reason: null, highestSchedule: highest, gatedItems, bindingFailures: [] }
}

/**
 * True when order status transitions beyond REQUESTED must be blocked.
 * Fail-closed: only an explicit NOT_REQUIRED / APPROVED gate is
 * non-blocking; PENDING, REJECTED, unknown, blank and null all block.
 */
export function isGateBlocking(gateStatus: string | null | undefined): boolean {
  return gateStatus !== 'NOT_REQUIRED' && gateStatus !== 'APPROVED'
}

export interface GateApprovalDecision {
  ok: boolean
  code: 'OK' | 'PRESCRIPTION_REQUIRED' | 'PRESCRIPTION_REJECTED' | 'SCHEDULE_X_BLOCKED'
  /** Human-readable reason; null when approval is allowed. */
  reason: string | null
  highestSchedule: ScheduleClass
  gatedItems: string[]
}

/**
 * May a pharmacist APPROVE a PENDING gate (PATCH /orders/[id]/gate)?
 *
 * Approving is the act that verifies the attached prescription, so an
 * attached, non-rejected prescription is enough — but with NO prescription
 * attached there is nothing to verify, and Schedule H/H1 items must never
 * be approved (P0: gate previously approved H/H1 orders with no Rx at all).
 * Schedule X is blocked unconditionally, even if such an order somehow
 * reached PENDING. `prescription` is null when the order has no
 * prescription attached (or the attached row no longer exists).
 */
export function evaluateGateApproval(
  items: GateItem[],
  prescription: { verificationStatus?: string | null; status?: string | null } | null | undefined,
): GateApprovalDecision {
  let highest: ScheduleClass = 'OTC'
  const gatedItems: string[] = []
  for (const item of items || []) {
    const med = item?.medicine ?? item
    const cls = classifySchedule(med)
    if (RANK[cls] > RANK[highest]) highest = cls
    if (cls !== 'OTC') {
      gatedItems.push(med?.name || med?.medicineName || item?.medicineName || 'medicine')
    }
  }

  if (highest === 'X') {
    return {
      ok: false,
      code: 'SCHEDULE_X_BLOCKED',
      reason: `Schedule X medicine (${gatedItems.join(', ')}) cannot be sold online`,
      highestSchedule: highest,
      gatedItems,
    }
  }
  if (highest === 'H' || highest === 'H1') {
    if (!prescription) {
      return {
        ok: false,
        code: 'PRESCRIPTION_REQUIRED',
        reason:
          `Schedule ${highest} items (${gatedItems.join(', ')}) cannot be approved ` +
          'without a prescription attached to the order',
        highestSchedule: highest,
        gatedItems,
      }
    }
    if (
      prescription.verificationStatus === 'REJECTED' ||
      prescription.status === 'REJECTED' ||
      prescription.status === 'EXPIRED'
    ) {
      return {
        ok: false,
        code: 'PRESCRIPTION_REJECTED',
        reason:
          `Schedule ${highest} items (${gatedItems.join(', ')}) cannot be approved ` +
          `against a ${prescription.status === 'EXPIRED' ? 'expired' : 'rejected'} prescription`,
        highestSchedule: highest,
        gatedItems,
      }
    }
  }
  return { ok: true, code: 'OK', reason: null, highestSchedule: highest, gatedItems }
}

// ---------------------------------------------------------------------------
// Counter bill (pharmacy/create-bill) — final-audit P1 + binding fix.
// The counter path creates an instantly-DELIVERED order from free-text
// prescription items, so it must be STRICTER than online ordering:
//  - every billed item must be on the prescription (an Rx with no lines
//    bills NOTHING — previously an empty line set skipped the check),
//  - billed quantity must not exceed the prescribed quantity,
//  - every item needs an explicit pharmacist-entered price in paise
//    (no placeholder ₹100/item pricing),
//  - Schedule X is blocked unconditionally,
//  - Schedule H/H1 — and any item whose OTC status is not proven —
//    require a VERIFIED, unexpired prescription. There is no PENDING
//    state: the bill dispenses now. Patient binding is structural in
//    the caller (the order is created for prescription.patientId); when
//    opts.patientId is supplied it must match.
// ---------------------------------------------------------------------------

export interface CounterBillItem {
  medicineName: string
  quantity?: number | null
  /** Explicit unit price in paise, entered by the pharmacist. Required. */
  pricePaise?: number | null
  mrpPaise?: number | null
  /** Catalogue match for schedule classification; null = unknown. */
  catalogue?: SchedulableMedicine | null
}

export interface CounterBillDecision {
  ok: boolean
  code: 'OK' | 'EMPTY_ITEMS' | 'ITEM_NOT_ON_PRESCRIPTION' | 'PRICE_REQUIRED' | 'SCHEDULE_X_BLOCKED' | 'VERIFIED_RX_REQUIRED' | 'RX_QUANTITY_EXCEEDED' | 'RX_EXPIRED' | 'RX_PATIENT_MISMATCH'
  reason: string | null
  highestSchedule: ScheduleClass
  gatedItems: string[]
  /** Sum of pricePaise * quantity; 0 when not ok. */
  medicineTotalPaise: bigint
}

export function isVerifiedPrescription(
  rx: { verificationStatus?: string | null; status?: string | null } | null | undefined,
): boolean {
  if (!rx) return false
  if ((rx.status || '').toUpperCase() === 'EXPIRED' || (rx.status || '').toUpperCase() === 'REJECTED') {
    return false
  }
  return rx.verificationStatus === 'VERIFIED' || rx.status === 'VERIFIED'
}

export function evaluateCounterBill(
  items: CounterBillItem[],
  prescription: GatePrescription | null | undefined,
  opts: EvaluateGateOptions = {},
): CounterBillDecision {
  const fail = (
    code: CounterBillDecision['code'],
    reason: string,
    highestSchedule: ScheduleClass = 'OTC',
    gatedItems: string[] = [],
  ): CounterBillDecision => ({ ok: false, code, reason, highestSchedule, gatedItems, medicineTotalPaise: 0n })

  if (!items || items.length === 0) return fail('EMPTY_ITEMS', 'items with explicit pricePaise are required for a counter bill')
  if (opts.patientId && prescription?.patientId !== opts.patientId) {
    return fail('RX_PATIENT_MISMATCH', 'prescription belongs to a different patient')
  }

  const rxItems = prescription?.items ?? []
  if (!rxItems.length) {
    return fail('ITEM_NOT_ON_PRESCRIPTION', 'prescription has no medicine lines — counter bills can only bill prescribed items')
  }

  let highest: ScheduleClass = 'OTC'
  const gatedItems: string[] = []
  let total = 0n
  const claimed = new Map<number, number>()
  const gatedEntries: { name: string; idx: number; qty: number }[] = []

  for (const item of items) {
    const name = (item.medicineName || '').trim()
    const catalogueMed: SchedulableMedicine = item.catalogue ?? { name }
    const idx = rxItems.findIndex(
      (rxItem) =>
        prescriptionItemCovers(rxItem, { ...catalogueMed, name: catalogueMed.name ?? name }) ||
        tokensEqual(medicineNameTokens(rxItem.medicineName), medicineNameTokens(name)),
    )
    if (!name || idx === -1) {
      return fail('ITEM_NOT_ON_PRESCRIPTION', `"${name || '(blank)'}" is not on this prescription — counter bills can only bill prescribed items`)
    }
    const qty = item.quantity ?? 1
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      return fail('PRICE_REQUIRED', `quantity for "${name}" must be a whole number between 1 and 1000`)
    }
    if (item.pricePaise == null || !Number.isInteger(item.pricePaise) || item.pricePaise <= 0) {
      return fail('PRICE_REQUIRED', `explicit pricePaise (> 0) is required for "${name}" — placeholder pricing is not allowed`)
    }
    // Unknown catalogue match = schedule unproven = gated (fail closed).
    const cls: ScheduleClass = item.catalogue ? classifySchedule(item.catalogue) : 'H'
    if (RANK[cls] > RANK[highest]) highest = cls
    if (cls !== 'OTC') {
      gatedItems.push(name)
      gatedEntries.push({ name, idx, qty })
    }
    total += BigInt(item.pricePaise) * BigInt(qty)
  }

  if (highest === 'X') {
    return fail('SCHEDULE_X_BLOCKED', `Schedule X medicine (${gatedItems.join(', ')}) cannot be dispensed through a counter bill`, highest, gatedItems)
  }
  if (highest === 'H' || highest === 'H1') {
    if (!isVerifiedPrescription(prescription)) {
      return fail(
        'VERIFIED_RX_REQUIRED',
        `Schedule ${highest} / unverified-catalogue items (${gatedItems.join(', ')}) require a VERIFIED prescription before counter dispensing`,
        highest,
        gatedItems,
      )
    }
    const expiryFailure = prescriptionExpiryFailure(
      prescription as GatePrescription,
      opts.now ?? new Date(),
      opts.rxMaxAgeDays ?? RX_AUTO_APPROVAL_MAX_AGE_DAYS,
    )
    if (expiryFailure) {
      return fail('RX_EXPIRED', `Counter dispensing blocked: ${expiryFailure}`, highest, gatedItems)
    }
    // Quantity binding for gated items: never dispense more than
    // prescribed. A missing prescribed quantity cannot prove coverage.
    // (Proven-OTC items need no prescription, so no quantity binding.)
    for (const entry of gatedEntries) {
      const prescribed = rxItems[entry.idx].quantity
      if (prescribed == null || !Number.isInteger(prescribed) || prescribed < 1) {
        return fail('RX_QUANTITY_EXCEEDED', `prescribed quantity for "${entry.name}" is not recorded — counter dispensing cannot prove coverage`, highest, gatedItems)
      }
      const claimedTotal = (claimed.get(entry.idx) ?? 0) + entry.qty
      claimed.set(entry.idx, claimedTotal)
      if (claimedTotal > prescribed) {
        return fail('RX_QUANTITY_EXCEEDED', `billed quantity ${claimedTotal} for "${entry.name}" exceeds prescribed quantity ${prescribed}`, highest, gatedItems)
      }
    }
  }
  return { ok: true, code: 'OK', reason: null, highestSchedule: highest, gatedItems, medicineTotalPaise: total }
}
