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
