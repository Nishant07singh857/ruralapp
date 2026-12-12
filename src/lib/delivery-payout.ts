// Delivery payout ledger + COD cash reconciliation math (90-day,
// partition C). Pure, unit-tested, integer paise (BigInt) throughout —
// no floats ever touch money; distance is the only float input and it
// is converted to paise with explicit rounding.
//
// Payout per delivered order:
//   baseFeePaise                                  (default ₹30)
// + perKmPaise * max(0, distanceKm - includedKm)  (default ₹8/km past 2 km)
// + codHandlingPaise if COD cash was collected    (default ₹5)
// Distance is pickup->patient straight-line km (haversine) recorded on
// the Delivery row; when geo is missing the distance component is 0
// and distanceKm is null — we pay the base fee, never an invented km.
//
// COD reconciliation: each COD delivery creates one CodReconciliation
// row (expected = payment amount, collected = cash partner took).
// collected != expected is a MISMATCH from birth. Partner deposits are
// allocated FIFO to open rows; a row is settled only when deposited
// covers collected AND an admin has verified (status flow handled in
// the API layer; the allocation/summary math lives here).

export interface PayoutConfig {
  baseFeePaise: bigint
  perKmPaise: bigint
  includedKm: number
  codHandlingPaise: bigint
}

export const DEFAULT_PAYOUT_CONFIG: PayoutConfig = {
  baseFeePaise: 3000n, // ₹30
  perKmPaise: 800n, // ₹8 / km
  includedKm: 2,
  codHandlingPaise: 500n, // ₹5
}

function envPaise(name: string, fallback: bigint): bigint {
  const raw = process.env[name]
  if (!raw) return fallback
  try {
    const v = BigInt(raw.trim())
    return v >= 0n ? v : fallback
  } catch {
    return fallback
  }
}

function envNumber(name: string, fallback: number): number {
  const v = Number(process.env[name])
  return Number.isFinite(v) && v >= 0 ? v : fallback
}

/** Payout config from env (DELIVERY_*_PAISE), defaults above. Server-only. */
export function payoutConfigFromEnv(): PayoutConfig {
  return {
    baseFeePaise: envPaise('DELIVERY_BASE_FEE_PAISE', DEFAULT_PAYOUT_CONFIG.baseFeePaise),
    perKmPaise: envPaise('DELIVERY_PER_KM_PAISE', DEFAULT_PAYOUT_CONFIG.perKmPaise),
    includedKm: envNumber('DELIVERY_INCLUDED_KM', DEFAULT_PAYOUT_CONFIG.includedKm),
    codHandlingPaise: envPaise('DELIVERY_COD_HANDLING_PAISE', DEFAULT_PAYOUT_CONFIG.codHandlingPaise),
  }
}

export interface PayoutBreakdown {
  baseFeePaise: bigint
  distanceFeePaise: bigint
  codHandlingPaise: bigint
  totalPaise: bigint
  distanceKm: number | null
  billableKm: number
}

export function computePayout(
  input: {
    distanceKm?: number | null
    isCod?: boolean
    codCollectedPaise?: bigint | number | null
  },
  config: PayoutConfig = DEFAULT_PAYOUT_CONFIG,
): PayoutBreakdown {
  const distanceKm =
    input.distanceKm != null && Number.isFinite(input.distanceKm) && input.distanceKm >= 0
      ? Math.round(input.distanceKm * 100) / 100
      : null
  const billableKm = distanceKm == null ? 0 : Math.max(0, distanceKm - config.includedKm)
  // Round half-up to the nearest paise.
  const distanceFeePaise = BigInt(Math.round(billableKm * Number(config.perKmPaise)))
  const collected =
    input.codCollectedPaise == null ? 0n : BigInt(input.codCollectedPaise)
  const codHandlingPaise = input.isCod && collected > 0n ? config.codHandlingPaise : 0n
  return {
    baseFeePaise: config.baseFeePaise,
    distanceFeePaise,
    codHandlingPaise,
    totalPaise: config.baseFeePaise + distanceFeePaise + codHandlingPaise,
    distanceKm,
    billableKm: Math.round(billableKm * 100) / 100,
  }
}

// ---------- COD reconciliation ----------

export type CodStatus = 'OPEN' | 'PARTIALLY_DEPOSITED' | 'DEPOSITED' | 'SETTLED' | 'MISMATCH'

export interface CodEntry {
  id: string
  expectedPaise: bigint
  collectedPaise: bigint
  depositedPaise: bigint
  status: string
  createdAt?: Date | string
}

/** Cash the partner still holds for one row (never negative). */
export function codOutstandingPaise(entry: Pick<CodEntry, 'collectedPaise' | 'depositedPaise'>): bigint {
  const due = entry.collectedPaise - entry.depositedPaise
  return due > 0n ? due : 0n
}

/** collected != expected at handover. Over-collection is also a mismatch. */
export function isCodMismatch(entry: Pick<CodEntry, 'expectedPaise' | 'collectedPaise'>): boolean {
  return entry.collectedPaise !== entry.expectedPaise
}

export function initialCodStatus(expectedPaise: bigint, collectedPaise: bigint): CodStatus {
  return collectedPaise !== expectedPaise ? 'MISMATCH' : 'OPEN'
}

export interface CodSummary {
  expectedPaise: bigint
  collectedPaise: bigint
  depositedPaise: bigint
  outstandingPaise: bigint
  mismatchCount: number
  mismatchPaise: bigint // sum of (collected - expected) over mismatched rows, signed
  openCount: number
}

export function summarizeCod(entries: CodEntry[]): CodSummary {
  let expected = 0n
  let collected = 0n
  let deposited = 0n
  let outstanding = 0n
  let mismatchPaise = 0n
  let mismatchCount = 0
  let openCount = 0
  for (const e of entries || []) {
    expected += e.expectedPaise
    collected += e.collectedPaise
    deposited += e.depositedPaise
    if (e.status !== 'SETTLED') {
      outstanding += codOutstandingPaise(e)
      openCount += 1
    }
    if (isCodMismatch(e)) {
      mismatchCount += 1
      mismatchPaise += e.collectedPaise - e.expectedPaise
    }
  }
  return {
    expectedPaise: expected,
    collectedPaise: collected,
    depositedPaise: deposited,
    outstandingPaise: outstanding,
    mismatchCount,
    mismatchPaise,
    openCount,
  }
}

export interface DepositAllocation {
  id: string
  appliedPaise: bigint
  newDepositedPaise: bigint
  newStatus: CodStatus
}

/**
 * Allocate a partner cash deposit FIFO (oldest open row first).
 * Returns per-row allocations plus any unallocated remainder (partner
 * deposited more than outstanding — caller must surface it, not drop
 * it). MISMATCH rows keep MISMATCH status until an admin settles them,
 * even when fully deposited: the discrepancy still needs a human.
 */
export function allocateDeposit(
  entries: CodEntry[],
  depositPaise: bigint,
): { allocations: DepositAllocation[]; unallocatedPaise: bigint } {
  if (depositPaise <= 0n) return { allocations: [], unallocatedPaise: depositPaise }
  const open = [...(entries || [])]
    .filter((e) => e.status !== 'SETTLED' && codOutstandingPaise(e) > 0n)
    .sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return ta - tb || a.id.localeCompare(b.id)
    })
  let remaining = depositPaise
  const allocations: DepositAllocation[] = []
  for (const e of open) {
    if (remaining <= 0n) break
    const applied = remaining < codOutstandingPaise(e) ? remaining : codOutstandingPaise(e)
    const newDeposited = e.depositedPaise + applied
    const fully = newDeposited >= e.collectedPaise
    const newStatus: CodStatus = isCodMismatch(e)
      ? 'MISMATCH'
      : fully
        ? 'DEPOSITED'
        : 'PARTIALLY_DEPOSITED'
    allocations.push({ id: e.id, appliedPaise: applied, newDepositedPaise: newDeposited, newStatus })
    remaining -= applied
  }
  return { allocations, unallocatedPaise: remaining }
}

// ---------- Earnings summary ----------

export interface PayoutEntry {
  totalPaise: bigint
  status: string // PENDING | APPROVED | PAID | VOID
  createdAt: Date | string
}

export interface EarningsSummary {
  todayPaise: bigint
  last7DaysPaise: bigint
  thisMonthPaise: bigint
  lifetimePaise: bigint
  pendingPaise: bigint // PENDING + APPROVED, not yet PAID
  paidPaise: bigint
  deliveries: number
}

/** Real earnings from payout rows. VOID rows never count. */
export function summarizeEarnings(payouts: PayoutEntry[], now: Date = new Date()): EarningsSummary {
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000
  let today = 0n
  let week = 0n
  let month = 0n
  let lifetime = 0n
  let pending = 0n
  let paid = 0n
  let deliveries = 0
  for (const p of payouts || []) {
    if (p.status === 'VOID') continue
    const t = new Date(p.createdAt).getTime()
    deliveries += 1
    lifetime += p.totalPaise
    if (t >= startOfDay) today += p.totalPaise
    if (t >= sevenDaysAgo) week += p.totalPaise
    if (t >= startOfMonth) month += p.totalPaise
    if (p.status === 'PAID') paid += p.totalPaise
    else pending += p.totalPaise
  }
  return {
    todayPaise: today,
    last7DaysPaise: week,
    thisMonthPaise: month,
    lifetimePaise: lifetime,
    pendingPaise: pending,
    paidPaise: paid,
    deliveries,
  }
}

/** YYYY-MM bucket for payout periods (local time). */
export function periodKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}
