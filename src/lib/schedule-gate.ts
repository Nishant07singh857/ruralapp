// Schedule H / H1 / X gate — pure helpers, no DB import (unit-testable).
//
// Indian Drugs & Cosmetics Rules schedules, as stored in the free-text
// Medicine.schedule column ('H' | 'H1' | 'Schedule X' | 'OTC' | null):
//   X   — must NEVER be sold online. Blocked unconditionally.
//   H1  — prescription required, dispensing register entry required.
//   H   — prescription required.
//   OTC — no prescription needed.
//
// Gate flow (foundation phase, PENDING flow): an order containing H/H1
// items without a VERIFIED prescription is still created, but with
// gateStatus=PENDING; it cannot be confirmed/dispensed until a pharmacist
// of that pharmacy approves it (PATCH /orders/[id]/gate). Schedule X
// orders are rejected outright at creation and never persisted.

export type ScheduleClass = 'X' | 'H1' | 'H' | 'OTC'

export type GateStatus = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED'

export interface SchedulableMedicine {
  schedule?: string | null
  prescriptionRequired?: boolean | null
  name?: string | null
  medicineName?: string | null
}

export interface GateItem extends SchedulableMedicine {
  medicine?: SchedulableMedicine | null
}

export interface GatePrescription {
  verificationStatus?: string | null
}

export interface GateDecision {
  gateStatus: GateStatus
  /** Human-readable reason; null when no gate applies. */
  reason: string | null
  /** Highest schedule class present in the items. */
  highestSchedule: ScheduleClass
  /** Names of items that triggered the gate (X or H/H1). */
  gatedItems: string[]
}

/**
 * Classify one medicine. Accepts a medicine-like object or a raw schedule
 * string. Unknown/empty schedule falls back to prescriptionRequired:
 * a medicine flagged Rx-required is treated as Schedule H (fail closed),
 * otherwise OTC.
 */
export function classifySchedule(
  medicine: SchedulableMedicine | string | null | undefined,
): ScheduleClass {
  const raw = typeof medicine === 'string' ? medicine : medicine?.schedule
  const normalised = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/^SCHEDULE[\s-]*/, '')
    .replace(/[\s-]/g, '')
  if (normalised === 'X') return 'X'
  if (normalised === 'H1') return 'H1'
  if (normalised === 'H') return 'H'
  if (normalised === 'OTC' || normalised === 'GSL' || normalised === 'NONE') return 'OTC'
  // Unknown label: fail closed when the catalogue says Rx is required.
  if (typeof medicine === 'object' && medicine?.prescriptionRequired) return 'H'
  return 'OTC'
}

const RANK: Record<ScheduleClass, number> = { OTC: 0, H: 1, H1: 2, X: 3 }

/**
 * Evaluate the dispensing gate for a set of order items.
 *
 * - Any Schedule X item  -> REJECTED (blocked always; caller must refuse
 *   the order, a verified prescription does not unblock X online sales).
 * - Any H/H1 item + prescription verificationStatus === 'VERIFIED'
 *   -> APPROVED (pharmacist verification already happened on the Rx).
 * - Any H/H1 item without a verified prescription -> PENDING
 *   (order may be created but not confirmed/dispensed until a pharmacist
 *   of the fulfilling pharmacy approves — see PATCH /orders/[id]/gate).
 * - Otherwise -> NOT_REQUIRED.
 */
export function evaluateGate(
  items: GateItem[],
  prescription: GatePrescription | null | undefined,
): GateDecision {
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
      gateStatus: 'REJECTED',
      reason: `Schedule X medicine (${gatedItems.join(', ')}) cannot be sold online`,
      highestSchedule: highest,
      gatedItems,
    }
  }
  if (highest === 'H' || highest === 'H1') {
    if (prescription?.verificationStatus === 'VERIFIED') {
      return {
        gateStatus: 'APPROVED',
        reason: `Schedule ${highest} items covered by a verified prescription`,
        highestSchedule: highest,
        gatedItems,
      }
    }
    return {
      gateStatus: 'PENDING',
      reason:
        `Schedule ${highest} items (${gatedItems.join(', ')}) require a verified ` +
        'prescription and pharmacist approval before dispensing',
      highestSchedule: highest,
      gatedItems,
    }
  }
  return { gateStatus: 'NOT_REQUIRED', reason: null, highestSchedule: highest, gatedItems }
}

/** True when order status transitions beyond REQUESTED must be blocked. */
export function isGateBlocking(gateStatus: string | null | undefined): boolean {
  return gateStatus === 'PENDING' || gateStatus === 'REJECTED'
}

// ---------------------------------------------------------------------------
// Counter bill (pharmacy/create-bill) — final-audit P1.
// The counter path creates an instantly-DELIVERED order from free-text
// prescription items, so it must be STRICTER than online ordering:
//  - every billed item must be on the prescription (no free-text add-ons),
//  - every item needs an explicit pharmacist-entered price in paise
//    (no placeholder ₹100/item pricing),
//  - Schedule X is blocked unconditionally,
//  - Schedule H/H1 — and any item with no catalogue match, whose schedule
//    therefore cannot be proven OTC (fail closed) — require a VERIFIED
//    prescription. There is no PENDING state: the bill dispenses now.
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
  code: 'OK' | 'EMPTY_ITEMS' | 'ITEM_NOT_ON_PRESCRIPTION' | 'PRICE_REQUIRED' | 'SCHEDULE_X_BLOCKED' | 'VERIFIED_RX_REQUIRED'
  reason: string | null
  highestSchedule: ScheduleClass
  gatedItems: string[]
  /** Sum of pricePaise * quantity; 0 when not ok. */
  medicineTotalPaise: bigint
}

export function isVerifiedPrescription(
  rx: { verificationStatus?: string | null; status?: string | null } | null | undefined,
): boolean {
  return rx?.verificationStatus === 'VERIFIED' || rx?.status === 'VERIFIED'
}

export function evaluateCounterBill(
  items: CounterBillItem[],
  prescription:
    | { verificationStatus?: string | null; status?: string | null; items?: { medicineName: string }[] }
    | null
    | undefined,
): CounterBillDecision {
  const fail = (
    code: CounterBillDecision['code'],
    reason: string,
    highestSchedule: ScheduleClass = 'OTC',
    gatedItems: string[] = [],
  ): CounterBillDecision => ({ ok: false, code, reason, highestSchedule, gatedItems, medicineTotalPaise: 0n })

  if (!items || items.length === 0) return fail('EMPTY_ITEMS', 'items with explicit pricePaise are required for a counter bill')

  const rxNames = new Set((prescription?.items ?? []).map((i) => i.medicineName.trim().toLowerCase()))
  let highest: ScheduleClass = 'OTC'
  const gatedItems: string[] = []
  let total = 0n

  for (const item of items) {
    const name = (item.medicineName || '').trim()
    if (!name || (rxNames.size > 0 && !rxNames.has(name.toLowerCase()))) {
      return fail('ITEM_NOT_ON_PRESCRIPTION', `"${name || '(blank)'}" is not on this prescription — counter bills can only bill prescribed items`)
    }
    const qty = item.quantity ?? 1
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) {
      return fail('PRICE_REQUIRED', `quantity for "${name}" must be a whole number between 1 and 1000`)
    }
    if (item.pricePaise == null || !Number.isInteger(item.pricePaise) || item.pricePaise <= 0) {
      return fail('PRICE_REQUIRED', `explicit pricePaise (> 0) is required for "${name}" — placeholder pricing is not allowed`)
    }
    total += BigInt(item.pricePaise) * BigInt(qty)

    // Unknown catalogue match = schedule unproven = gated (fail closed).
    const cls: ScheduleClass = item.catalogue ? classifySchedule(item.catalogue) : 'H'
    if (RANK[cls] > RANK[highest]) highest = cls
    if (cls !== 'OTC') gatedItems.push(name)
  }

  if (highest === 'X') {
    return fail('SCHEDULE_X_BLOCKED', `Schedule X medicine (${gatedItems.join(', ')}) cannot be dispensed through a counter bill`, highest, gatedItems)
  }
  if ((highest === 'H' || highest === 'H1') && !isVerifiedPrescription(prescription)) {
    return fail(
      'VERIFIED_RX_REQUIRED',
      `Schedule ${highest} / unverified-catalogue items (${gatedItems.join(', ')}) require a VERIFIED prescription before counter dispensing`,
      highest,
      gatedItems,
    )
  }
  return { ok: true, code: 'OK', reason: null, highestSchedule: highest, gatedItems, medicineTotalPaise: total }
}
