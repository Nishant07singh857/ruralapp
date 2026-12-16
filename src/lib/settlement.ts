// Pharmacy settlement, commission, payout-ledger, invoice & reconciliation.
//
// Money rule: integer PAISE (BigInt) everywhere — see src/lib/money.ts.
// Rates are basis points (bps): 100 bps = 1%, 10000 bps = 100%.
//
// This module is PURE logic first (no DB import at module load, unit-tested
// in tests/unit/settlement.test.ts). The DB section at the bottom lazy-loads
// @/lib/db and codes against the CommissionRule / Settlement / SettlementLine
// / Payout / PayoutLedgerEntry / Invoice models (schema additions are listed
// verbatim in the 90-day parts file for the coordinator to add; until the
// Prisma client is regenerated those delegates are accessed via `any`).
//
// Settlement basis (honest, no invented money):
//   - Only DELIVERED orders with a SUCCESS / PARTIAL_REFUND / REFUNDED
//     online payment are settleable; SUCCESS refunds are deducted via
//     refundPaise (deduped by gatewayRef) so a partially-refunded order
//     never settles gross-in-full.
//     COD money is collected by the pharmacy itself, so it never enters a
//     platform payout (it would double-pay the pharmacy).
//   - Gross = Order.medicineTotal (item revenue). Delivery fee is passed
//     through to the pharmacy; platformFee was charged to the patient and
//     is NOT deducted again here.
//   - Commission is charged per order-item line so category rules apply;
//     precedence: per-pharmacy override > per-category > default rule >
//     env default (SETTLEMENT_DEFAULT_COMMISSION_BPS, fallback 1000 = 10%).
//   - GST is charged on the commission (platform's supply to the pharmacy).
//   - TDS is withheld from the pharmacy payable (rate configurable; the
//     applicable section/rate — e.g. 194-O — must be confirmed with the
//     company's CA before first payout; defaults are placeholders, not
//     tax advice). GST TCS u/s 52 is NOT modelled yet — see parts file.
//   - netPayable = gross + deliveryFees - commission - gstOnCommission
//                  - tds - refunds. Negative net is carried as a negative
//     payable (never silently floored to 0); payout approval refuses it.

export const DEFAULT_COMMISSION_BPS = 1000 // 10%
export const DEFAULT_GST_ON_COMMISSION_BPS = 1800 // 18%
export const DEFAULT_TDS_BPS = 10 // 0.1% placeholder — confirm with CA

export type CommissionScope = 'DEFAULT' | 'CATEGORY' | 'PHARMACY'

export interface CommissionRuleInput {
  scope: CommissionScope | string
  pharmacyId?: string | null
  category?: string | null
  rateBps: number
  active?: boolean
  effectiveFrom?: Date | string | null
  effectiveTo?: Date | string | null
}

export interface SettlementConfig {
  defaultCommissionBps?: number
  gstOnCommissionBps?: number
  tdsBps?: number
}

function envBps(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : fallback
}

export function settlementConfigFromEnv(): Required<SettlementConfig> {
  return {
    defaultCommissionBps: envBps('SETTLEMENT_DEFAULT_COMMISSION_BPS', DEFAULT_COMMISSION_BPS),
    gstOnCommissionBps: envBps('SETTLEMENT_GST_ON_COMMISSION_BPS', DEFAULT_GST_ON_COMMISSION_BPS),
    tdsBps: envBps('SETTLEMENT_TDS_BPS', DEFAULT_TDS_BPS),
  }
}

/** Exact bps-of-paise, rounded to nearest paise, halves away from zero. */
export function bpsOfPaise(paise: bigint, bps: number): bigint {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) {
    throw new RangeError(`bps must be an integer in [0,10000], got ${bps}`)
  }
  const numerator = paise * BigInt(bps)
  const denominator = 10000n
  const quotient = numerator / denominator
  const remainder = numerator % denominator
  const absRemainder = remainder < 0n ? -remainder : remainder
  if (absRemainder * 2n >= denominator) return quotient + (numerator < 0n ? -1n : 1n)
  return quotient
}

function ruleAppliesAt(rule: CommissionRuleInput, at: Date): boolean {
  if (rule.active === false) return false
  if (rule.effectiveFrom && new Date(rule.effectiveFrom) > at) return false
  if (rule.effectiveTo && new Date(rule.effectiveTo) <= at) return false
  return true
}

export interface ResolvedCommission {
  rateBps: number
  source: 'PHARMACY' | 'CATEGORY' | 'DEFAULT_RULE' | 'ENV_DEFAULT'
}

/**
 * Commission precedence: per-pharmacy override > per-category > default
 * rule > env/config default. Category match is case-insensitive; when
 * several rules of the winning scope apply, the latest effectiveFrom wins.
 */
export function resolveCommissionRateBps(
  rules: CommissionRuleInput[],
  input: { pharmacyId: string; category?: string | null; at?: Date; defaultBps?: number },
): ResolvedCommission {
  const at = input.at ?? new Date()
  const applicable = rules.filter((r) => ruleAppliesAt(r, at))
  const pickLatest = (candidates: CommissionRuleInput[]) =>
    candidates.sort(
      (a, b) =>
        new Date(b.effectiveFrom ?? 0).getTime() - new Date(a.effectiveFrom ?? 0).getTime(),
    )[0]

  const pharmacyRule = pickLatest(
    applicable.filter((r) => r.scope === 'PHARMACY' && r.pharmacyId === input.pharmacyId),
  )
  if (pharmacyRule) return { rateBps: pharmacyRule.rateBps, source: 'PHARMACY' }

  const category = input.category?.trim().toLowerCase()
  if (category) {
    const categoryRule = pickLatest(
      applicable.filter(
        (r) => r.scope === 'CATEGORY' && r.category?.trim().toLowerCase() === category,
      ),
    )
    if (categoryRule) return { rateBps: categoryRule.rateBps, source: 'CATEGORY' }
  }

  const defaultRule = pickLatest(applicable.filter((r) => r.scope === 'DEFAULT'))
  if (defaultRule) return { rateBps: defaultRule.rateBps, source: 'DEFAULT_RULE' }

  return { rateBps: input.defaultBps ?? DEFAULT_COMMISSION_BPS, source: 'ENV_DEFAULT' }
}

// ---------- Weekly settlement cycle (Mon 00:00 IST .. next Mon, exclusive) ----------

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000 // IST is fixed UTC+5:30, no DST

export interface SettlementCycle {
  cycleKey: string // e.g. "W-2026-12-07" (Monday, IST)
  periodStart: Date // inclusive, UTC instant of Mon 00:00 IST
  periodEnd: Date // exclusive, next Mon 00:00 IST
}

export function weeklyCycleFor(date: Date): SettlementCycle {
  const ist = new Date(date.getTime() + IST_OFFSET_MS)
  const day = ist.getUTCDay() // 0=Sun .. 6=Sat, in IST wall-clock
  const daysSinceMonday = (day + 6) % 7
  const mondayIstMidnightUtcMs =
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - daysSinceMonday) -
    IST_OFFSET_MS
  const periodStart = new Date(mondayIstMidnightUtcMs)
  const periodEnd = new Date(mondayIstMidnightUtcMs + 7 * 24 * 60 * 60 * 1000)
  const mondayIst = new Date(periodStart.getTime() + IST_OFFSET_MS)
  const cycleKey = `W-${mondayIst.toISOString().slice(0, 10)}`
  return { cycleKey, periodStart, periodEnd }
}

/** The most recent fully-completed weekly cycle relative to `now`. */
export function previousCompletedCycle(now: Date = new Date()): SettlementCycle {
  const current = weeklyCycleFor(now)
  return weeklyCycleFor(new Date(current.periodStart.getTime() - 1))
}

// ---------- Settlement computation ----------

export interface SettlementOrderLineInput {
  orderId: string
  grossPaise: bigint // medicineTotal
  deliveryFeePaise?: bigint
  refundPaise?: bigint
  /** Item lines for category-wise commission; sums should equal grossPaise. */
  items?: Array<{ category?: string | null; amountPaise: bigint }>
}

export interface ComputedSettlementLine {
  orderId: string
  grossPaise: bigint
  deliveryFeePaise: bigint
  refundPaise: bigint
  commissionPaise: bigint
  /** Weighted-average rate actually applied (bps), for display/audit. */
  effectiveRateBps: number
}

export interface ComputedSettlement {
  lines: ComputedSettlementLine[]
  orderCount: number
  grossPaise: bigint
  deliveryFeePaise: bigint
  refundPaise: bigint
  commissionPaise: bigint
  gstOnCommissionPaise: bigint
  tdsPaise: bigint
  netPayablePaise: bigint
}

export function computeSettlement(input: {
  pharmacyId: string
  orders: SettlementOrderLineInput[]
  rules?: CommissionRuleInput[]
  config?: SettlementConfig
  at?: Date
}): ComputedSettlement {
  const rules = input.rules ?? []
  const defaultBps = input.config?.defaultCommissionBps ?? DEFAULT_COMMISSION_BPS
  const gstBps = input.config?.gstOnCommissionBps ?? DEFAULT_GST_ON_COMMISSION_BPS
  const tdsBps = input.config?.tdsBps ?? DEFAULT_TDS_BPS

  const lines: ComputedSettlementLine[] = input.orders.map((order) => {
    if (order.grossPaise < 0n) throw new RangeError(`grossPaise negative for order ${order.orderId}`)
    if ((order.deliveryFeePaise ?? 0n) < 0n) throw new RangeError(`deliveryFeePaise negative for order ${order.orderId}`)
    if ((order.refundPaise ?? 0n) < 0n) throw new RangeError(`refundPaise negative for order ${order.orderId}`)
    for (const item of order.items ?? []) {
      if (item.amountPaise < 0n) throw new RangeError(`item amountPaise negative for order ${order.orderId}`)
    }
    const itemLines =
      order.items && order.items.length > 0
        ? order.items
        : [{ category: null, amountPaise: order.grossPaise }]
    let commissionPaise = 0n
    for (const item of itemLines) {
      const { rateBps } = resolveCommissionRateBps(rules, {
        pharmacyId: input.pharmacyId,
        category: item.category,
        at: input.at,
        defaultBps,
      })
      commissionPaise += bpsOfPaise(item.amountPaise, rateBps)
    }
    const effectiveRateBps =
      order.grossPaise > 0n
        ? Math.round(Number((commissionPaise * 10000n) / order.grossPaise))
        : 0
    return {
      orderId: order.orderId,
      grossPaise: order.grossPaise,
      deliveryFeePaise: order.deliveryFeePaise ?? 0n,
      refundPaise: order.refundPaise ?? 0n,
      commissionPaise,
      effectiveRateBps,
    }
  })

  const sum = (pick: (l: ComputedSettlementLine) => bigint) =>
    lines.reduce((total, l) => total + pick(l), 0n)
  const grossPaise = sum((l) => l.grossPaise)
  const deliveryFeePaise = sum((l) => l.deliveryFeePaise)
  const refundPaise = sum((l) => l.refundPaise)
  const commissionPaise = sum((l) => l.commissionPaise)
  const gstOnCommissionPaise = bpsOfPaise(commissionPaise, gstBps)
  const tdsPaise = bpsOfPaise(grossPaise, tdsBps)
  const netPayablePaise =
    grossPaise + deliveryFeePaise - commissionPaise - gstOnCommissionPaise - tdsPaise - refundPaise

  return {
    lines,
    orderCount: lines.length,
    grossPaise,
    deliveryFeePaise,
    refundPaise,
    commissionPaise,
    gstOnCommissionPaise,
    tdsPaise,
    netPayablePaise,
  }
}

/**
 * Refunded paise for one payment, from its PaymentTransaction rows.
 * Only SUCCESS refunds count (a PENDING claim has not moved money; a
 * FAILED one never will). Rows are deduped by gatewayRef: the refund
 * claim row and the provider webhook can both record the same gateway
 * refund id, and counting both would deduct it twice. Rows without a
 * gatewayRef each count once. Negative amounts are corrupt data — throw.
 */
export function refundPaiseForPaymentTransactions(
  transactions: Array<{ type: string; status: string; amountPaise: bigint; gatewayRef?: string | null }> | null | undefined,
): bigint {
  const seenGatewayRefs = new Set<string>()
  let total = 0n
  for (const t of transactions ?? []) {
    if (t.type !== 'REFUND' || t.status !== 'SUCCESS') continue
    if (t.amountPaise < 0n) throw new RangeError('refund transaction amountPaise negative')
    if (t.gatewayRef) {
      if (seenGatewayRefs.has(t.gatewayRef)) continue
      seenGatewayRefs.add(t.gatewayRef)
    }
    total += t.amountPaise
  }
  return total
}

/** Payment statuses whose delivered orders enter settlement (refunds deducted). */
export const SETTLEABLE_PAYMENT_STATUSES = ['SUCCESS', 'PARTIAL_REFUND', 'REFUNDED'] as const

// ---------- Double-entry payout ledger ----------

export type LedgerAccount =
  | 'ORDER_REVENUE_CLEARING'
  | 'PHARMACY_PAYABLE'
  | 'PLATFORM_COMMISSION'
  | 'GST_PAYABLE'
  | 'TDS_PAYABLE'
  | 'REFUND_CLEARING'
  | 'PAYOUT_CLEARING'

export interface LedgerEntryInput {
  account: LedgerAccount
  direction: 'DEBIT' | 'CREDIT'
  amountPaise: bigint // always > 0; direction carries the sign
  referenceType?: string
  referenceId?: string
  memo?: string
}

export function ledgerTotals(entries: LedgerEntryInput[]): {
  debitPaise: bigint
  creditPaise: bigint
  balanced: boolean
} {
  let debitPaise = 0n
  let creditPaise = 0n
  for (const e of entries) {
    if (e.amountPaise <= 0n) throw new RangeError('ledger entry amountPaise must be > 0')
    if (e.direction === 'DEBIT') debitPaise += e.amountPaise
    else creditPaise += e.amountPaise
  }
  return { debitPaise, creditPaise, balanced: debitPaise === creditPaise }
}

export function assertLedgerBalanced(entries: LedgerEntryInput[]): void {
  const { debitPaise, creditPaise, balanced } = ledgerTotals(entries)
  if (!balanced) {
    throw new Error(`Ledger imbalance: debits ${debitPaise} != credits ${creditPaise} (paise)`)
  }
}

function nonZero(entries: LedgerEntryInput[]): LedgerEntryInput[] {
  return entries.filter((e) => e.amountPaise > 0n)
}

/**
 * Entries recognising a settlement. Balanced by construction:
 *   Dr ORDER_REVENUE_CLEARING  gross + deliveryFees
 *     Cr PHARMACY_PAYABLE      netPayable
 *     Cr PLATFORM_COMMISSION   commission
 *     Cr GST_PAYABLE           gstOnCommission
 *     Cr TDS_PAYABLE           tds
 *     Cr REFUND_CLEARING       refunds
 * A negative netPayable flips to a debit on PHARMACY_PAYABLE (amount owed
 * back by the pharmacy) so the entry set stays balanced and honest.
 */
export function buildSettlementLedgerEntries(
  computed: Omit<
    ComputedSettlement,
    'lines' | 'orderCount'
  >,
  referenceId: string,
): LedgerEntryInput[] {
  const entries: LedgerEntryInput[] = [
    {
      account: 'ORDER_REVENUE_CLEARING',
      direction: 'DEBIT',
      amountPaise: computed.grossPaise + computed.deliveryFeePaise,
      referenceType: 'SETTLEMENT',
      referenceId,
      memo: 'Settleable order revenue recognised',
    },
    {
      account: 'PHARMACY_PAYABLE',
      direction: computed.netPayablePaise >= 0n ? 'CREDIT' : 'DEBIT',
      amountPaise:
        computed.netPayablePaise >= 0n ? computed.netPayablePaise : -computed.netPayablePaise,
      referenceType: 'SETTLEMENT',
      referenceId,
      memo: 'Net payable to pharmacy',
    },
    {
      account: 'PLATFORM_COMMISSION',
      direction: 'CREDIT',
      amountPaise: computed.commissionPaise,
      referenceType: 'SETTLEMENT',
      referenceId,
    },
    {
      account: 'GST_PAYABLE',
      direction: 'CREDIT',
      amountPaise: computed.gstOnCommissionPaise,
      referenceType: 'SETTLEMENT',
      referenceId,
      memo: 'GST on commission',
    },
    {
      account: 'TDS_PAYABLE',
      direction: 'CREDIT',
      amountPaise: computed.tdsPaise,
      referenceType: 'SETTLEMENT',
      referenceId,
      memo: 'TDS withheld from pharmacy',
    },
    {
      account: 'REFUND_CLEARING',
      direction: 'CREDIT',
      amountPaise: computed.refundPaise,
      referenceType: 'SETTLEMENT',
      referenceId,
    },
  ]
  const result = nonZero(entries)
  assertLedgerBalanced(result)
  return result
}

/** Entries for money actually leaving to the pharmacy: Dr payable, Cr clearing. */
export function buildPayoutLedgerEntries(
  amountPaise: bigint,
  referenceId: string,
): LedgerEntryInput[] {
  if (amountPaise <= 0n) throw new RangeError('payout amountPaise must be > 0')
  const entries: LedgerEntryInput[] = [
    {
      account: 'PHARMACY_PAYABLE',
      direction: 'DEBIT',
      amountPaise,
      referenceType: 'PAYOUT',
      referenceId,
      memo: 'Payout to pharmacy bank account',
    },
    {
      account: 'PAYOUT_CLEARING',
      direction: 'CREDIT',
      amountPaise,
      referenceType: 'PAYOUT',
      referenceId,
    },
  ]
  assertLedgerBalanced(entries)
  return entries
}

/**
 * Reversal of a payout debit when the payout fails / is reversed by the
 * provider after PROCESSING: Cr PHARMACY_PAYABLE (payable restored),
 * Dr PAYOUT_CLEARING. Without this the pharmacy's payable balance stays
 * debited for money that never left.
 */
export function buildPayoutReversalLedgerEntries(
  amountPaise: bigint,
  referenceId: string,
): LedgerEntryInput[] {
  if (amountPaise <= 0n) throw new RangeError('payout reversal amountPaise must be > 0')
  const entries: LedgerEntryInput[] = [
    {
      account: 'PHARMACY_PAYABLE',
      direction: 'CREDIT',
      amountPaise,
      referenceType: 'PAYOUT_REVERSAL',
      referenceId,
      memo: 'Payout failed/reversed — payable restored',
    },
    {
      account: 'PAYOUT_CLEARING',
      direction: 'DEBIT',
      amountPaise,
      referenceType: 'PAYOUT_REVERSAL',
      referenceId,
    },
  ]
  assertLedgerBalanced(entries)
  return entries
}

/**
 * Ledger entries needed to move a payout's net PHARMACY_PAYABLE debit to
 * the desired state (amountPaise while PROCESSING/PAID, 0 when FAILED).
 * Idempotent: already in the desired state -> no entries. A partial /
 * unexpected net is corrupt — throw rather than guess.
 */
export function payoutLedgerAdjustmentEntries(
  existing: Array<{ account: string; direction: string; amountPaise: bigint }>,
  amountPaise: bigint,
  payoutId: string,
  desiredNetDebitPaise: bigint,
): LedgerEntryInput[] {
  let netDebit = 0n
  for (const e of existing) {
    if (e.account !== 'PHARMACY_PAYABLE') continue
    netDebit += e.direction === 'DEBIT' ? e.amountPaise : -e.amountPaise
  }
  if (netDebit === desiredNetDebitPaise) return []
  if (netDebit === 0n && desiredNetDebitPaise === amountPaise) {
    return buildPayoutLedgerEntries(amountPaise, payoutId)
  }
  if (netDebit === amountPaise && desiredNetDebitPaise === 0n) {
    return buildPayoutReversalLedgerEntries(amountPaise, payoutId)
  }
  throw new Error(
    `Payout ${payoutId} ledger net debit ${netDebit} cannot move to ${desiredNetDebitPaise} (amount ${amountPaise})`,
  )
}

/** Signed balance of one account: credits - debits (payable-style). */
export function accountBalancePaise(
  entries: Array<{ account: string; direction: string; amountPaise: bigint }>,
  account: LedgerAccount,
): bigint {
  let balance = 0n
  for (const e of entries) {
    if (e.account !== account) continue
    balance += e.direction === 'CREDIT' ? e.amountPaise : -e.amountPaise
  }
  return balance
}

// ---------- Commission invoice ----------

/** Indian financial year label for a date, e.g. 2026-12-12 -> "2026-27". */
export function financialYearLabel(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS)
  const year = ist.getUTCFullYear()
  const startYear = ist.getUTCMonth() >= 3 ? year : year - 1 // FY starts 1 April
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`
}

export function invoiceNumber(sequence: number, issuedAt: Date, prefix = 'INV'): string {
  if (!Number.isInteger(sequence) || sequence <= 0) {
    throw new RangeError(`invoice sequence must be a positive integer, got ${sequence}`)
  }
  return `${prefix}/${financialYearLabel(issuedAt)}/${String(sequence).padStart(6, '0')}`
}

export interface InvoiceData {
  invoiceNumber: string
  issuedAt: Date
  periodStart: Date
  periodEnd: Date
  lineItems: Array<{ description: string; amountPaise: bigint }>
  subtotalPaise: bigint // commission (taxable value)
  cgstPaise: bigint
  sgstPaise: bigint
  igstPaise: bigint
  totalPaise: bigint // subtotal + GST — amount the pharmacy owes the platform
}

/**
 * Commission tax-invoice data for a settlement. Intra-state supply splits
 * GST into CGST+SGST (odd paise goes to CGST so the split sums exactly);
 * inter-state is all IGST. Caller decides intraState from platform vs
 * pharmacy state/GSTIN — never guessed here.
 */
export function buildInvoiceData(input: {
  sequence: number
  issuedAt: Date
  periodStart: Date
  periodEnd: Date
  commissionPaise: bigint
  gstOnCommissionPaise: bigint
  intraState: boolean
  orderCount: number
  prefix?: string
}): InvoiceData {
  const gst = input.gstOnCommissionPaise
  const cgstPaise = input.intraState ? (gst + 1n) / 2n : 0n
  const sgstPaise = input.intraState ? gst - cgstPaise : 0n
  const igstPaise = input.intraState ? 0n : gst
  const lineItems = [
    {
      description: `Platform commission on ${input.orderCount} settled order(s)`,
      amountPaise: input.commissionPaise,
    },
    ...(cgstPaise > 0n ? [{ description: 'CGST on commission', amountPaise: cgstPaise }] : []),
    ...(sgstPaise > 0n ? [{ description: 'SGST on commission', amountPaise: sgstPaise }] : []),
    ...(igstPaise > 0n ? [{ description: 'IGST on commission', amountPaise: igstPaise }] : []),
  ]
  return {
    invoiceNumber: invoiceNumber(input.sequence, input.issuedAt, input.prefix),
    issuedAt: input.issuedAt,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    lineItems,
    subtotalPaise: input.commissionPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalPaise: input.commissionPaise + gst,
  }
}

// ---------- Reconciliation (orders vs payments vs settlements/payouts) ----------

export type MismatchType =
  | 'DELIVERED_ORDER_WITHOUT_SUCCESS_PAYMENT'
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'PAYMENT_WITHOUT_ORDER'
  | 'DUPLICATE_SUCCESS_PAYMENT'
  | 'SETTLEMENT_LEDGER_IMBALANCE'
  | 'PAID_SETTLEMENT_WITHOUT_PAYOUT'
  | 'PAYOUT_AMOUNT_MISMATCH'
  | 'PAYOUT_WITHOUT_SETTLEMENT'

export interface ReconciliationMismatch {
  type: MismatchType
  referenceId: string
  expectedPaise: bigint | null
  actualPaise: bigint | null
  diffPaise: bigint | null // actual - expected
  detail: string
}

export interface ReconciliationReport {
  ok: boolean
  mismatches: ReconciliationMismatch[]
  totals: {
    deliveredOrders: number
    deliveredOrderTotalPaise: bigint
    successPayments: number
    successPaymentTotalPaise: bigint
    settlements: number
    settlementNetPayablePaise: bigint
    paidPayouts: number
    paidPayoutTotalPaise: bigint
  }
}

/**
 * Pure three-way reconciliation. COD orders (method COD) are expected to
 * have no online SUCCESS payment and are not flagged. Refunded payments
 * are ignored for amount checks (refund flow owns them).
 */
export function reconcile(input: {
  orders: Array<{ id: string; status: string; totalAmountPaise: bigint }>
  payments: Array<{
    id: string
    orderId: string
    amountPaise: bigint
    status: string
    method?: string | null
  }>
  settlements?: Array<{ id: string; status: string; netPayablePaise: bigint }>
  payouts?: Array<{ id: string; settlementId: string; amountPaise: bigint; status: string }>
  ledgerEntries?: Array<{
    settlementId?: string | null
    direction: string
    amountPaise: bigint
  }>
}): ReconciliationReport {
  const mismatches: ReconciliationMismatch[] = []
  const orderById = new Map(input.orders.map((o) => [o.id, o]))
  const successPayments = input.payments.filter((p) => p.status === 'SUCCESS')
  const successByOrder = new Map<string, typeof successPayments>()
  for (const p of successPayments) {
    const list = successByOrder.get(p.orderId) ?? []
    list.push(p)
    successByOrder.set(p.orderId, list)
  }

  const delivered = input.orders.filter((o) => o.status === 'DELIVERED')
  for (const order of delivered) {
    const payments = successByOrder.get(order.id) ?? []
    const anyPayment = input.payments.find((p) => p.orderId === order.id)
    if (payments.length === 0 && anyPayment?.method !== 'COD') {
      mismatches.push({
        type: 'DELIVERED_ORDER_WITHOUT_SUCCESS_PAYMENT',
        referenceId: order.id,
        expectedPaise: order.totalAmountPaise,
        actualPaise: 0n,
        diffPaise: -order.totalAmountPaise,
        detail: 'Delivered order has no SUCCESS payment (and is not COD)',
      })
    }
  }

  for (const [orderId, payments] of successByOrder) {
    const order = orderById.get(orderId)
    if (!order) {
      for (const p of payments) {
        mismatches.push({
          type: 'PAYMENT_WITHOUT_ORDER',
          referenceId: p.id,
          expectedPaise: null,
          actualPaise: p.amountPaise,
          diffPaise: null,
          detail: `SUCCESS payment references unknown order ${orderId}`,
        })
      }
      continue
    }
    if (payments.length > 1) {
      mismatches.push({
        type: 'DUPLICATE_SUCCESS_PAYMENT',
        referenceId: orderId,
        expectedPaise: order.totalAmountPaise,
        actualPaise: payments.reduce((s, p) => s + p.amountPaise, 0n),
        diffPaise:
          payments.reduce((s, p) => s + p.amountPaise, 0n) - order.totalAmountPaise,
        detail: `${payments.length} SUCCESS payments for one order`,
      })
    }
    for (const p of payments) {
      if (p.amountPaise !== order.totalAmountPaise) {
        mismatches.push({
          type: 'PAYMENT_AMOUNT_MISMATCH',
          referenceId: p.id,
          expectedPaise: order.totalAmountPaise,
          actualPaise: p.amountPaise,
          diffPaise: p.amountPaise - order.totalAmountPaise,
          detail: `Payment amount differs from order total (order ${orderId})`,
        })
      }
    }
  }

  const settlements = input.settlements ?? []
  const payouts = input.payouts ?? []
  const settlementById = new Map(settlements.map((s) => [s.id, s]))
  const paidPayouts = payouts.filter((p) => p.status === 'PAID')

  for (const settlement of settlements) {
    if (settlement.status === 'PAID') {
      const payout = paidPayouts.find((p) => p.settlementId === settlement.id)
      if (!payout) {
        mismatches.push({
          type: 'PAID_SETTLEMENT_WITHOUT_PAYOUT',
          referenceId: settlement.id,
          expectedPaise: settlement.netPayablePaise,
          actualPaise: 0n,
          diffPaise: -settlement.netPayablePaise,
          detail: 'Settlement marked PAID but no PAID payout exists',
        })
      }
    }
  }
  for (const payout of paidPayouts) {
    const settlement = settlementById.get(payout.settlementId)
    if (!settlement) {
      mismatches.push({
        type: 'PAYOUT_WITHOUT_SETTLEMENT',
        referenceId: payout.id,
        expectedPaise: null,
        actualPaise: payout.amountPaise,
        diffPaise: null,
        detail: `PAID payout references unknown settlement ${payout.settlementId}`,
      })
    } else if (payout.amountPaise !== settlement.netPayablePaise) {
      mismatches.push({
        type: 'PAYOUT_AMOUNT_MISMATCH',
        referenceId: payout.id,
        expectedPaise: settlement.netPayablePaise,
        actualPaise: payout.amountPaise,
        diffPaise: payout.amountPaise - settlement.netPayablePaise,
        detail: 'Paid payout amount differs from settlement net payable',
      })
    }
  }

  if (input.ledgerEntries) {
    const bySettlement = new Map<string, { debit: bigint; credit: bigint }>()
    for (const e of input.ledgerEntries) {
      if (!e.settlementId) continue
      const bucket = bySettlement.get(e.settlementId) ?? { debit: 0n, credit: 0n }
      if (e.direction === 'DEBIT') bucket.debit += e.amountPaise
      else bucket.credit += e.amountPaise
      bySettlement.set(e.settlementId, bucket)
    }
    for (const [settlementId, bucket] of bySettlement) {
      if (bucket.debit !== bucket.credit) {
        mismatches.push({
          type: 'SETTLEMENT_LEDGER_IMBALANCE',
          referenceId: settlementId,
          expectedPaise: bucket.debit,
          actualPaise: bucket.credit,
          diffPaise: bucket.credit - bucket.debit,
          detail: 'Settlement ledger debits do not equal credits',
        })
      }
    }
  }

  return {
    ok: mismatches.length === 0,
    mismatches,
    totals: {
      deliveredOrders: delivered.length,
      deliveredOrderTotalPaise: delivered.reduce((s, o) => s + o.totalAmountPaise, 0n),
      successPayments: successPayments.length,
      successPaymentTotalPaise: successPayments.reduce((s, p) => s + p.amountPaise, 0n),
      settlements: settlements.length,
      settlementNetPayablePaise: settlements.reduce((s, x) => s + x.netPayablePaise, 0n),
      paidPayouts: paidPayouts.length,
      paidPayoutTotalPaise: paidPayouts.reduce((s, p) => s + p.amountPaise, 0n),
    },
  }
}

// ---------- DB layer (lazy db import; new-model delegates via `any`) ----------

async function loadDb(): Promise<any> {
  const { db } = await import('@/lib/db')
  return db as any
}

export class SettlementError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'SettlementError'
    this.code = code
  }
}

/**
 * Generate (or return the existing) DRAFT settlement for one pharmacy and
 * cycle. Idempotent on (pharmacyId, cycleKey); orders already attached to
 * any SettlementLine are never settled twice. Ledger entries + commission
 * invoice are written in the same transaction as the settlement.
 */
export async function generateSettlement(input: {
  pharmacyId: string
  cycle?: SettlementCycle
  actorId?: string
}): Promise<{ settlement: any; created: boolean }> {
  const db = await loadDb()
  const cycle = input.cycle ?? previousCompletedCycle()

  const existing = await db.settlement.findUnique({
    where: { pharmacyId_cycleKey: { pharmacyId: input.pharmacyId, cycleKey: cycle.cycleKey } },
  })
  if (existing) return { settlement: existing, created: false }

  const pharmacy = await db.pharmacy.findUnique({
    where: { id: input.pharmacyId },
    select: { id: true, name: true, state: true, gstin: true },
  })
  if (!pharmacy) throw new SettlementError('PHARMACY_NOT_FOUND', 'Pharmacy not found')

  const [rules, orders] = await Promise.all([
    db.commissionRule.findMany({ where: { active: true } }),
    db.order.findMany({
      where: {
        pharmacyId: input.pharmacyId,
        status: 'DELIVERED',
        updatedAt: { gte: cycle.periodStart, lt: cycle.periodEnd },
        // Partially/fully refunded delivered orders still settle: gross
        // is recognised and the refund is deducted (refundPaise below),
        // never gross-in-full and never silently dropped.
        payment: { status: { in: [...SETTLEABLE_PAYMENT_STATUSES] }, method: { not: 'COD' } },
        settlementLine: null,
      },
      include: {
        items: { include: { medicine: { select: { category: true } } } },
        payment: {
          select: {
            status: true,
            transactions: {
              where: { type: 'REFUND', status: 'SUCCESS' },
              select: { type: true, status: true, amountPaise: true, gatewayRef: true },
            },
          },
        },
      },
      orderBy: { updatedAt: 'asc' },
    }),
  ])

  const computed = computeSettlement({
    pharmacyId: input.pharmacyId,
    rules,
    config: settlementConfigFromEnv(),
    at: cycle.periodEnd,
    orders: orders.map((o: any) => ({
      orderId: o.id,
      grossPaise: BigInt(o.medicineTotal),
      deliveryFeePaise: BigInt(o.deliveryFee),
      refundPaise: refundPaiseForPaymentTransactions(o.payment?.transactions),
      items: o.items.map((it: any) => ({
        category: it.medicine?.category ?? null,
        amountPaise: BigInt(it.price) * BigInt(it.quantity),
      })),
    })),
  })

  const platformState = process.env.PLATFORM_STATE?.trim().toLowerCase()
  const intraState = Boolean(
    platformState && pharmacy.state && platformState === String(pharmacy.state).trim().toLowerCase(),
  )

  const settlement = await db.$transaction(async (tx: any) => {
    const created = await tx.settlement.create({
      data: {
        pharmacyId: input.pharmacyId,
        cycleKey: cycle.cycleKey,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        status: 'DRAFT',
        orderCount: computed.orderCount,
        grossPaise: computed.grossPaise,
        deliveryFeePaise: computed.deliveryFeePaise,
        refundPaise: computed.refundPaise,
        commissionPaise: computed.commissionPaise,
        gstOnCommissionPaise: computed.gstOnCommissionPaise,
        tdsPaise: computed.tdsPaise,
        netPayablePaise: computed.netPayablePaise,
        generatedBy: input.actorId ?? null,
      },
    })
    if (computed.lines.length > 0) {
      await tx.settlementLine.createMany({
        data: computed.lines.map((l) => ({
          settlementId: created.id,
          orderId: l.orderId,
          grossPaise: l.grossPaise,
          deliveryFeePaise: l.deliveryFeePaise,
          refundPaise: l.refundPaise,
          commissionPaise: l.commissionPaise,
          effectiveRateBps: l.effectiveRateBps,
        })),
      })
    }
    const entries = buildSettlementLedgerEntries(computed, created.id)
    if (entries.length > 0) {
      await tx.payoutLedgerEntry.createMany({
        data: entries.map((e) => ({
          settlementId: created.id,
          pharmacyId: input.pharmacyId,
          account: e.account,
          direction: e.direction,
          amountPaise: e.amountPaise,
          referenceType: e.referenceType ?? null,
          referenceId: e.referenceId ?? null,
          memo: e.memo ?? null,
        })),
      })
    }
    if (computed.commissionPaise > 0n) {
      // Sequence = invoice count in this FY + 1, inside the transaction.
      // The unique invoiceNumber constraint is the backstop against races;
      // a collision fails the whole generation rather than duplicating.
      const fyStart = new Date(`${financialYearLabel(new Date()).slice(0, 4)}-04-01T00:00:00.000Z`)
      const prior = await tx.invoice.count({ where: { issuedAt: { gte: fyStart } } })
      const invoice = buildInvoiceData({
        sequence: prior + 1,
        issuedAt: new Date(),
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        commissionPaise: computed.commissionPaise,
        gstOnCommissionPaise: computed.gstOnCommissionPaise,
        intraState,
        orderCount: computed.orderCount,
      })
      await tx.invoice.create({
        data: {
          invoiceNumber: invoice.invoiceNumber,
          settlementId: created.id,
          pharmacyId: input.pharmacyId,
          type: 'COMMISSION',
          status: 'ISSUED',
          issuedAt: invoice.issuedAt,
          periodStart: invoice.periodStart,
          periodEnd: invoice.periodEnd,
          subtotalPaise: invoice.subtotalPaise,
          cgstPaise: invoice.cgstPaise,
          sgstPaise: invoice.sgstPaise,
          igstPaise: invoice.igstPaise,
          totalPaise: invoice.totalPaise,
          lineItemsJson: JSON.stringify(
            invoice.lineItems.map((li) => ({
              description: li.description,
              amountPaise: li.amountPaise.toString(),
            })),
          ),
          pharmacyGstin: pharmacy.gstin ?? null,
          platformGstin: process.env.PLATFORM_GSTIN?.trim() || null,
        },
      })
    }
    return created
  })

  return { settlement, created: true }
}

/** Provider statuses that mean the money did NOT / will not leave. */
export const PAYOUT_PROVIDER_FAILURE_STATUSES = ['failed', 'rejected', 'reversed', 'cancelled'] as const
/** Provider statuses that mean the payout is legitimately in flight. */
export const PAYOUT_PROVIDER_PROCESSING_STATUSES = ['queued', 'processing', 'pending'] as const

async function writePayoutLedgerAdjustment(
  tx: any,
  input: { payout: any; desiredNetDebitPaise: bigint },
): Promise<void> {
  const existing = await tx.payoutLedgerEntry.findMany({ where: { payoutId: input.payout.id } })
  const entries = payoutLedgerAdjustmentEntries(
    existing.map((e: any) => ({
      account: e.account, direction: e.direction, amountPaise: BigInt(e.amountPaise),
    })),
    BigInt(input.payout.amountPaise),
    input.payout.id,
    input.desiredNetDebitPaise,
  )
  if (entries.length > 0) {
    await tx.payoutLedgerEntry.createMany({
      data: entries.map((e) => ({
        settlementId: input.payout.settlementId,
        payoutId: input.payout.id,
        pharmacyId: input.payout.pharmacyId,
        account: e.account,
        direction: e.direction,
        amountPaise: e.amountPaise,
        referenceType: e.referenceType ?? null,
        referenceId: e.referenceId ?? null,
        memo: e.memo ?? null,
      })),
    })
  }
}

/**
 * Mark a payout FAILED/REVERSED and reverse its ledger debit in the same
 * transaction, restoring PHARMACY_PAYABLE. Idempotent: a payout whose
 * debit was already reversed (or never written) writes no new entries.
 * This is the entry point for provider webhooks / status sync / admin
 * failure recording — a PROCESSING debit must never outlive a failure.
 */
export async function recordPayoutFailure(
  db: any,
  input: { payout: any; reason: string; status?: 'FAILED' | 'REVERSED' },
): Promise<any> {
  return db.$transaction(async (tx: any) => {
    const updated = await tx.payout.update({
      where: { id: input.payout.id },
      data: {
        status: input.status ?? 'FAILED',
        failureReason: input.reason.slice(0, 500),
        paidAt: null,
      },
    })
    await writePayoutLedgerAdjustment(tx, { payout: input.payout, desiredNetDebitPaise: 0n })
    return updated
  })
}

/**
 * Apply a provider payout status to the payout + ledger + settlement.
 * processed -> PAID (ledger debit, settlement PAID); queued/processing/
 * pending -> PROCESSING (ledger debit stands); failed/rejected/reversed/
 * cancelled -> FAILED/REVERSED with the debit reversed. An UNKNOWN
 * status stays PROCESSING but writes NO ledger debit — money state is
 * never asserted on a status we do not understand.
 */
export async function applyPayoutProviderStatus(
  db: any,
  input: { payout: any; providerStatus: string; providerRef?: string | null },
): Promise<{ payout: any; outcome: 'PAID' | 'PROCESSING' | 'FAILED' | 'UNKNOWN' }> {
  const status = (input.providerStatus || '').trim().toLowerCase()
  if ((PAYOUT_PROVIDER_FAILURE_STATUSES as readonly string[]).includes(status)) {
    const payout = await recordPayoutFailure(db, {
      payout: input.payout,
      reason: `Provider payout ${status}`,
      status: status === 'reversed' ? 'REVERSED' : 'FAILED',
    })
    return { payout, outcome: 'FAILED' }
  }
  const paid = status === 'processed'
  const processing = (PAYOUT_PROVIDER_PROCESSING_STATUSES as readonly string[]).includes(status)
  const payout = await db.$transaction(async (tx: any) => {
    const updated = await tx.payout.update({
      where: { id: input.payout.id },
      data: {
        status: paid ? 'PAID' : 'PROCESSING',
        providerRef: input.providerRef ?? input.payout.providerRef ?? null,
        paidAt: paid ? new Date() : null,
        failureReason: null,
      },
    })
    if (paid || processing) {
      await writePayoutLedgerAdjustment(tx, {
        payout: input.payout,
        desiredNetDebitPaise: BigInt(input.payout.amountPaise),
      })
    }
    if (paid) {
      await tx.settlement.update({
        where: { id: input.payout.settlementId },
        data: { status: 'PAID' },
      })
    }
    return updated
  })
  return { payout, outcome: paid ? 'PAID' : processing ? 'PROCESSING' : 'UNKNOWN' }
}

/**
 * Reconcile stuck PROCESSING payouts against the provider (cron tick).
 * Each payout with a providerRef is fetched and applied through
 * applyPayoutProviderStatus, so a terminal failure reverses the ledger
 * debit and a processed payout settles — a PROCESSING debit never
 * outlives the provider outcome. Fetch failures leave the payout
 * untouched for the next tick (counted, never faked).
 */
export async function syncProcessingPayouts(
  db: any,
  input: {
    fetchPayout: (providerRef: string) => Promise<{ id: string; status: string }>
    limit?: number
  },
): Promise<{ checked: number; paid: number; failed: number; processing: number; unknown: number; errors: number }> {
  const payouts = await db.payout.findMany({
    where: { status: 'PROCESSING', providerRef: { not: null } },
    orderBy: { updatedAt: 'asc' },
    take: Math.min(Math.max(input.limit ?? 50, 1), 200),
  })
  const summary = { checked: 0, paid: 0, failed: 0, processing: 0, unknown: 0, errors: 0 }
  for (const payout of payouts) {
    summary.checked += 1
    try {
      const live = await input.fetchPayout(payout.providerRef)
      if (live.id !== payout.providerRef) throw new Error('provider payout id mismatch')
      const { outcome } = await applyPayoutProviderStatus(db, {
        payout,
        providerStatus: live.status,
        providerRef: live.id,
      })
      if (outcome === 'PAID') summary.paid += 1
      else if (outcome === 'FAILED') summary.failed += 1
      else if (outcome === 'PROCESSING') summary.processing += 1
      else summary.unknown += 1
    } catch {
      summary.errors += 1
    }
  }
  return summary
}

/**
 * Approve a DRAFT settlement and attempt its payout via RazorpayX.
 * Fail-closed: missing provider config / fund account leaves the
 * settlement APPROVED (not PAID) and the payout FAILED with the reason —
 * never a fake PAID. Safe to retry: the payout row + idempotency key are
 * reused, and payout ledger entries are written exactly once.
 */
export async function approveAndPaySettlement(input: {
  settlementId: string
  actorId: string
}): Promise<{ settlement: any; payout: any }> {
  const db = await loadDb()
  const settlement = await db.settlement.findUnique({
    where: { id: input.settlementId },
    include: { pharmacy: { select: { id: true, name: true, razorpayxFundAccountId: true } } },
  })
  if (!settlement) throw new SettlementError('SETTLEMENT_NOT_FOUND', 'Settlement not found')
  if (settlement.status === 'PAID') {
    const payout = await db.payout.findUnique({ where: { settlementId: settlement.id } })
    return { settlement, payout }
  }
  if (settlement.status !== 'DRAFT' && settlement.status !== 'APPROVED') {
    throw new SettlementError(
      'SETTLEMENT_NOT_APPROVABLE',
      `Settlement in status ${settlement.status} cannot be approved/paid`,
    )
  }
  const amountPaise = BigInt(settlement.netPayablePaise)
  if (amountPaise <= 0n) {
    throw new SettlementError(
      'SETTLEMENT_NON_POSITIVE',
      'Net payable is zero or negative; nothing to pay out (resolve manually)',
    )
  }

  const approved =
    settlement.status === 'APPROVED'
      ? settlement
      : await db.settlement.update({
          where: { id: settlement.id },
          data: { status: 'APPROVED', approvedBy: input.actorId, approvedAt: new Date() },
        })

  const payout = await db.payout.upsert({
    where: { settlementId: settlement.id },
    create: {
      settlementId: settlement.id,
      pharmacyId: settlement.pharmacyId,
      amountPaise,
      status: 'PENDING',
      method: 'RAZORPAYX',
      idempotencyKey: `payout:${settlement.id}`,
      initiatedBy: input.actorId,
    },
    update: { status: 'PENDING', failureReason: null, initiatedBy: input.actorId },
  })

  const failPayout = async (reason: string) => {
    // Reverses any PROCESSING ledger debit from a prior attempt, so a
    // failed retry never leaves the pharmacy payable debited.
    await recordPayoutFailure(db, { payout, reason })
    throw new SettlementError('PAYOUT_FAILED', reason)
  }

  if (!settlement.pharmacy?.razorpayxFundAccountId) {
    await failPayout(
      'Pharmacy has no RazorpayX fund account on file (razorpayxFundAccountId missing); payout not attempted',
    )
  }

  const { createRazorpayXPayout } = await import('@/lib/payments/razorpayx')
  let providerResult: { id: string; status: string }
  try {
    providerResult = await createRazorpayXPayout({
      fundAccountId: settlement.pharmacy.razorpayxFundAccountId,
      amountPaise,
      idempotencyKey: payout.idempotencyKey,
      referenceId: settlement.id,
      narration: `Settlement ${settlement.cycleKey}`,
    })
  } catch (err: any) {
    await failPayout(err?.message || 'RazorpayX payout failed')
    throw err // unreachable
  }

  // Terminal provider failure (rejected/failed/reversed) is a failure,
  // not PROCESSING: record it, reverse any ledger debit, and throw.
  const { payout: updatedPayout, outcome } = await applyPayoutProviderStatus(db, {
    payout,
    providerStatus: providerResult!.status,
    providerRef: providerResult!.id,
  })
  if (outcome === 'FAILED') {
    throw new SettlementError(
      'PAYOUT_FAILED',
      `RazorpayX payout ${providerResult!.status}; ledger debit reversed`,
    )
  }

  const finalSettlement = await db.settlement.findUnique({ where: { id: settlement.id } })
  return { settlement: finalSettlement ?? approved, payout: updatedPayout }
}

/** Real ledger-backed earnings for one pharmacy (no mock numbers). */
export async function getPharmacyEarnings(pharmacyId: string) {
  const db = await loadDb()
  const [settlements, payouts, invoices, ledgerEntries, unsettledOrders, rules] =
    await Promise.all([
      db.settlement.findMany({
        where: { pharmacyId },
        orderBy: { periodStart: 'desc' },
        take: 52,
      }),
      db.payout.findMany({ where: { pharmacyId }, orderBy: { createdAt: 'desc' }, take: 52 }),
      db.invoice.findMany({ where: { pharmacyId }, orderBy: { issuedAt: 'desc' }, take: 52 }),
      db.payoutLedgerEntry.findMany({ where: { pharmacyId } }),
      db.order.findMany({
        where: {
          pharmacyId,
          status: 'DELIVERED',
          payment: { status: { in: [...SETTLEABLE_PAYMENT_STATUSES] }, method: { not: 'COD' } },
          settlementLine: null,
        },
        include: {
          items: { include: { medicine: { select: { category: true } } } },
          payment: {
            select: {
              transactions: {
                where: { type: 'REFUND', status: 'SUCCESS' },
                select: { type: true, status: true, amountPaise: true, gatewayRef: true },
              },
            },
          },
        },
      }),
      db.commissionRule.findMany({ where: { active: true } }),
    ])

  const payableBalancePaise = accountBalancePaise(
    ledgerEntries.map((e: any) => ({
      account: e.account,
      direction: e.direction,
      amountPaise: BigInt(e.amountPaise),
    })),
    'PHARMACY_PAYABLE',
  )
  const paidOutPaise = payouts
    .filter((p: any) => p.status === 'PAID')
    .reduce((s: bigint, p: any) => s + BigInt(p.amountPaise), 0n)
  const lifetimeNetPayablePaise = settlements.reduce(
    (s: bigint, x: any) => s + BigInt(x.netPayablePaise),
    0n,
  )
  const lifetimeGrossPaise = settlements.reduce(
    (s: bigint, x: any) => s + BigInt(x.grossPaise),
    0n,
  )
  const lifetimeCommissionPaise = settlements.reduce(
    (s: bigint, x: any) => s + BigInt(x.commissionPaise),
    0n,
  )

  // Unsettled = delivered + paid online, not yet in any settlement.
  // Computed with the same engine so the estimate matches generation.
  const unsettled = computeSettlement({
    pharmacyId,
    rules,
    config: settlementConfigFromEnv(),
    orders: unsettledOrders.map((o: any) => ({
      orderId: o.id,
      grossPaise: BigInt(o.medicineTotal),
      deliveryFeePaise: BigInt(o.deliveryFee),
      refundPaise: refundPaiseForPaymentTransactions(o.payment?.transactions),
      items: o.items.map((it: any) => ({
        category: it.medicine?.category ?? null,
        amountPaise: BigInt(it.price) * BigInt(it.quantity),
      })),
    })),
  })

  return {
    payableBalancePaise,
    paidOutPaise,
    lifetimeGrossPaise,
    lifetimeCommissionPaise,
    lifetimeNetPayablePaise,
    unsettled: {
      orderCount: unsettled.orderCount,
      grossPaise: unsettled.grossPaise,
      estimatedCommissionPaise: unsettled.commissionPaise,
      estimatedNetPayablePaise: unsettled.netPayablePaise,
    },
    settlements,
    payouts,
    invoices,
  }
}

/** DB-backed reconciliation over a window (defaults: last 30 days). */
export async function runReconciliation(input?: { from?: Date; to?: Date }) {
  const db = await loadDb()
  const to = input?.to ?? new Date()
  const from = input?.from ?? new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000)
  const [orders, payments, settlements, payouts, ledgerEntries] = await Promise.all([
    db.order.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { id: true, status: true, totalAmount: true },
    }),
    db.payment.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { id: true, orderId: true, amount: true, status: true, method: true },
    }),
    db.settlement.findMany({
      where: { periodStart: { gte: from, lt: to } },
      select: { id: true, status: true, netPayablePaise: true },
    }),
    db.payout.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { id: true, settlementId: true, amountPaise: true, status: true },
    }),
    db.payoutLedgerEntry.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { settlementId: true, direction: true, amountPaise: true },
    }),
  ])
  // Ledger imbalance must be judged per settlement over ALL its entries,
  // not just windowed ones — refetch entries for settlements in window.
  const settlementIds = settlements.map((s: any) => s.id)
  const fullLedger =
    settlementIds.length > 0
      ? await db.payoutLedgerEntry.findMany({
          where: { settlementId: { in: settlementIds }, payoutId: null },
          select: { settlementId: true, direction: true, amountPaise: true },
        })
      : ledgerEntries
  return {
    from,
    to,
    report: reconcile({
      orders: orders.map((o: any) => ({
        id: o.id,
        status: o.status,
        totalAmountPaise: BigInt(o.totalAmount),
      })),
      payments: payments.map((p: any) => ({
        id: p.id,
        orderId: p.orderId,
        amountPaise: BigInt(p.amount),
        status: p.status,
        method: p.method,
      })),
      settlements: settlements.map((s: any) => ({
        id: s.id,
        status: s.status,
        netPayablePaise: BigInt(s.netPayablePaise),
      })),
      payouts: payouts.map((p: any) => ({
        id: p.id,
        settlementId: p.settlementId,
        amountPaise: BigInt(p.amountPaise),
        status: p.status,
      })),
      ledgerEntries: fullLedger.map((e: any) => ({
        settlementId: e.settlementId,
        direction: e.direction,
        amountPaise: BigInt(e.amountPaise),
      })),
    }),
  }
}
