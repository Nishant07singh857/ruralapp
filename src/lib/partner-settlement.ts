// Doctor / lab partner settlement (audit D-20: "doctor & lab money
// doesn't move"). Mirrors the pharmacy engine in src/lib/settlement.ts:
// weekly IST cycle, integer paise, commission + GST-on-commission + TDS,
// balanced double-entry ledger, idempotent generation, admin-approved
// RazorpayX payout with ledger reversal on provider failure.
//
// Settlement basis (honest, no invented money): ONLY platform-collected
// revenue settles —
//   DOCTOR: Appointment status=COMPLETED and paymentStatus=PAID
//   LAB:    LabOrder status in (REPORT_READY, DELIVERED), paymentStatus=PAID
// Pay-at-clinic / PENDING rows never enter: paying them out would send
// money the platform never collected. Until an online capture leg marks
// rows PAID, generation honestly produces zero-item DRAFTs.
//
// Commission precedence: per-partner rule (scope DOCTOR/LAB) >
// partner-type default rule (DOCTOR_DEFAULT/LAB_DEFAULT) > env
// SETTLEMENT_DOCTOR_COMMISSION_BPS / SETTLEMENT_LAB_COMMISSION_BPS >
// SETTLEMENT_DEFAULT_COMMISSION_BPS. GST/TDS share the pharmacy env
// rates (CA to confirm per partner type before first payout).

import {
  bpsOfPaise,
  previousCompletedCycle,
  settlementConfigFromEnv,
  assertLedgerBalanced,
  planPayoutFailureTransition,
  planPayoutProviderTransition,
  payoutModeForAccountType,
  type CommissionRuleInput,
  type LedgerEntryInput,
  type SettlementCycle,
} from '@/lib/settlement'
import { payoutOnboardingCoolingOffVerdict } from '@/lib/payout-onboarding'

export type PartnerType = 'DOCTOR' | 'LAB'

export function isPartnerType(v: unknown): v is PartnerType {
  return v === 'DOCTOR' || v === 'LAB'
}

export class PartnerSettlementError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'PartnerSettlementError'
    this.code = code
  }
}

// ---------- Commission resolution (pure) ----------

export interface PartnerCommissionRuleInput extends CommissionRuleInput {
  doctorId?: string | null
  labId?: string | null
}

function envBps(name: string): number | null {
  const raw = process.env[name]?.trim()
  if (!raw) return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n <= 10000 ? n : null
}

export function partnerCommissionEnvBps(partnerType: PartnerType): number {
  return (
    envBps(partnerType === 'DOCTOR' ? 'SETTLEMENT_DOCTOR_COMMISSION_BPS' : 'SETTLEMENT_LAB_COMMISSION_BPS') ??
    settlementConfigFromEnv().defaultCommissionBps
  )
}

export function resolvePartnerCommissionRateBps(
  rules: PartnerCommissionRuleInput[],
  input: { partnerType: PartnerType; partnerId: string; at?: Date; defaultBps?: number },
): { rateBps: number; source: 'PARTNER' | 'PARTNER_TYPE_DEFAULT' | 'ENV_DEFAULT' } {
  const at = input.at ?? new Date()
  const applicable = rules.filter(
    (r) =>
      r.active !== false &&
      (!r.effectiveFrom || new Date(r.effectiveFrom) <= at) &&
      (!r.effectiveTo || new Date(r.effectiveTo) > at),
  )
  const pickLatest = (candidates: PartnerCommissionRuleInput[]) =>
    candidates.sort(
      (a, b) => new Date(b.effectiveFrom ?? 0).getTime() - new Date(a.effectiveFrom ?? 0).getTime(),
    )[0]

  const partnerRule = pickLatest(
    applicable.filter((r) =>
      input.partnerType === 'DOCTOR'
        ? r.scope === 'DOCTOR' && r.doctorId === input.partnerId
        : r.scope === 'LAB' && r.labId === input.partnerId,
    ),
  )
  if (partnerRule) return { rateBps: partnerRule.rateBps, source: 'PARTNER' }

  const typeDefault = pickLatest(
    applicable.filter((r) => r.scope === `${input.partnerType}_DEFAULT`),
  )
  if (typeDefault) return { rateBps: typeDefault.rateBps, source: 'PARTNER_TYPE_DEFAULT' }

  return {
    rateBps: input.defaultBps ?? partnerCommissionEnvBps(input.partnerType),
    source: 'ENV_DEFAULT',
  }
}

// ---------- Computation (pure) ----------

export interface PartnerSettlementItemInput {
  /** Appointment id (DOCTOR) or LabOrder id (LAB). */
  sourceId: string
  grossPaise: bigint
  refundPaise?: bigint
}

export interface ComputedPartnerSettlement {
  lines: Array<{
    sourceId: string
    grossPaise: bigint
    refundPaise: bigint
    commissionPaise: bigint
    effectiveRateBps: number
  }>
  itemCount: number
  grossPaise: bigint
  refundPaise: bigint
  commissionPaise: bigint
  gstOnCommissionPaise: bigint
  tdsPaise: bigint
  netPayablePaise: bigint
}

export function computePartnerSettlement(input: {
  partnerType: PartnerType
  partnerId: string
  items: PartnerSettlementItemInput[]
  rules?: PartnerCommissionRuleInput[]
  config?: { defaultCommissionBps?: number; gstOnCommissionBps?: number; tdsBps?: number }
  at?: Date
}): ComputedPartnerSettlement {
  const env = settlementConfigFromEnv()
  const { rateBps } = resolvePartnerCommissionRateBps(input.rules ?? [], {
    partnerType: input.partnerType,
    partnerId: input.partnerId,
    at: input.at,
    defaultBps: input.config?.defaultCommissionBps,
  })
  const gstBps = input.config?.gstOnCommissionBps ?? env.gstOnCommissionBps
  const tdsBps = input.config?.tdsBps ?? env.tdsBps

  const lines = input.items.map((item) => {
    if (item.grossPaise < 0n) throw new RangeError(`grossPaise negative for ${item.sourceId}`)
    if ((item.refundPaise ?? 0n) < 0n) throw new RangeError(`refundPaise negative for ${item.sourceId}`)
    return {
      sourceId: item.sourceId,
      grossPaise: item.grossPaise,
      refundPaise: item.refundPaise ?? 0n,
      commissionPaise: bpsOfPaise(item.grossPaise, rateBps),
      effectiveRateBps: rateBps,
    }
  })
  const sum = (pick: (l: (typeof lines)[number]) => bigint) =>
    lines.reduce((total, l) => total + pick(l), 0n)
  const grossPaise = sum((l) => l.grossPaise)
  const refundPaise = sum((l) => l.refundPaise)
  const commissionPaise = sum((l) => l.commissionPaise)
  const gstOnCommissionPaise = bpsOfPaise(commissionPaise, gstBps)
  const tdsPaise = bpsOfPaise(grossPaise, tdsBps)
  const netPayablePaise = grossPaise - commissionPaise - gstOnCommissionPaise - tdsPaise - refundPaise
  return {
    lines,
    itemCount: lines.length,
    grossPaise,
    refundPaise,
    commissionPaise,
    gstOnCommissionPaise,
    tdsPaise,
    netPayablePaise,
  }
}

// ---------- Ledger (pure, balanced by construction) ----------
// Accounts reuse the pharmacy names where the meaning is identical
// (PLATFORM_COMMISSION/GST_PAYABLE/TDS_PAYABLE/REFUND_CLEARING/
// PAYOUT_CLEARING); partner-specific: PARTNER_REVENUE_CLEARING,
// PARTNER_PAYABLE. LedgerEntryInput.account is typed to the pharmacy
// union, so entries are built as PartnerLedgerEntryInput and balance is
// asserted with the shared checker via a cast.

export interface PartnerLedgerEntryInput {
  account: string
  direction: 'DEBIT' | 'CREDIT'
  amountPaise: bigint
  referenceType?: string
  referenceId?: string
  memo?: string
}

function balanced(entries: PartnerLedgerEntryInput[]): PartnerLedgerEntryInput[] {
  const result = entries.filter((e) => e.amountPaise > 0n)
  assertLedgerBalanced(result as LedgerEntryInput[])
  return result
}

export function buildPartnerSettlementLedgerEntries(
  computed: Omit<ComputedPartnerSettlement, 'lines' | 'itemCount'>,
  referenceId: string,
): PartnerLedgerEntryInput[] {
  return balanced([
    {
      account: 'PARTNER_REVENUE_CLEARING',
      direction: 'DEBIT',
      amountPaise: computed.grossPaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
      memo: 'Settleable partner revenue recognised',
    },
    {
      account: 'PARTNER_PAYABLE',
      direction: computed.netPayablePaise >= 0n ? 'CREDIT' : 'DEBIT',
      amountPaise: computed.netPayablePaise >= 0n ? computed.netPayablePaise : -computed.netPayablePaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
      memo: 'Net payable to partner',
    },
    {
      account: 'PLATFORM_COMMISSION',
      direction: 'CREDIT',
      amountPaise: computed.commissionPaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
    },
    {
      account: 'GST_PAYABLE',
      direction: 'CREDIT',
      amountPaise: computed.gstOnCommissionPaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
      memo: 'GST on commission',
    },
    {
      account: 'TDS_PAYABLE',
      direction: 'CREDIT',
      amountPaise: computed.tdsPaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
      memo: 'TDS withheld from partner',
    },
    {
      account: 'REFUND_CLEARING',
      direction: 'CREDIT',
      amountPaise: computed.refundPaise,
      referenceType: 'PARTNER_SETTLEMENT',
      referenceId,
    },
  ])
}

export function buildPartnerPayoutLedgerEntries(
  amountPaise: bigint,
  referenceId: string,
): PartnerLedgerEntryInput[] {
  if (amountPaise <= 0n) throw new RangeError('payout amountPaise must be > 0')
  return balanced([
    {
      account: 'PARTNER_PAYABLE',
      direction: 'DEBIT',
      amountPaise,
      referenceType: 'PARTNER_PAYOUT',
      referenceId,
      memo: 'Payout to partner bank account',
    },
    {
      account: 'PAYOUT_CLEARING',
      direction: 'CREDIT',
      amountPaise,
      referenceType: 'PARTNER_PAYOUT',
      referenceId,
    },
  ])
}

export function buildPartnerPayoutReversalLedgerEntries(
  amountPaise: bigint,
  referenceId: string,
): PartnerLedgerEntryInput[] {
  if (amountPaise <= 0n) throw new RangeError('payout reversal amountPaise must be > 0')
  return balanced([
    {
      account: 'PARTNER_PAYABLE',
      direction: 'CREDIT',
      amountPaise,
      referenceType: 'PARTNER_PAYOUT_REVERSAL',
      referenceId,
      memo: 'Payout failed/reversed — payable restored',
    },
    {
      account: 'PAYOUT_CLEARING',
      direction: 'DEBIT',
      amountPaise,
      referenceType: 'PARTNER_PAYOUT_REVERSAL',
      referenceId,
    },
  ])
}

/** Idempotent move of a payout's net PARTNER_PAYABLE debit (mirrors pharmacy). */
export function partnerPayoutLedgerAdjustmentEntries(
  existing: Array<{ account: string; direction: string; amountPaise: bigint }>,
  amountPaise: bigint,
  payoutId: string,
  desiredNetDebitPaise: bigint,
): PartnerLedgerEntryInput[] {
  let netDebit = 0n
  for (const e of existing) {
    if (e.account !== 'PARTNER_PAYABLE') continue
    netDebit += e.direction === 'DEBIT' ? e.amountPaise : -e.amountPaise
  }
  if (netDebit === desiredNetDebitPaise) return []
  if (netDebit === 0n && desiredNetDebitPaise === amountPaise) {
    return buildPartnerPayoutLedgerEntries(amountPaise, payoutId)
  }
  if (netDebit === amountPaise && desiredNetDebitPaise === 0n) {
    return buildPartnerPayoutReversalLedgerEntries(amountPaise, payoutId)
  }
  throw new Error(
    `Partner payout ${payoutId} ledger net debit ${netDebit} cannot move to ${desiredNetDebitPaise} (amount ${amountPaise})`,
  )
}

// ---------- DB layer (db injectable for tests) ----------

async function loadDb(): Promise<any> {
  const { db } = await import('@/lib/db')
  return db as any
}

function partnerWhere(partnerType: PartnerType, partnerId: string) {
  return partnerType === 'DOCTOR' ? { doctorId: partnerId } : { labId: partnerId }
}

async function settleableItems(
  db: any,
  partnerType: PartnerType,
  partnerId: string,
  cycle: SettlementCycle,
): Promise<PartnerSettlementItemInput[]> {
  if (partnerType === 'DOCTOR') {
    const rows = await db.appointment.findMany({
      where: {
        doctorId: partnerId,
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        fee: { gt: 0 },
        updatedAt: { gte: cycle.periodStart, lt: cycle.periodEnd },
        partnerSettlementLine: null,
      },
      select: { id: true, fee: true },
      orderBy: { updatedAt: 'asc' },
    })
    return rows.map((r: any) => ({ sourceId: r.id, grossPaise: BigInt(r.fee) }))
  }
  const rows = await db.labOrder.findMany({
    where: {
      labId: partnerId,
      status: { in: ['REPORT_READY', 'DELIVERED'] },
      paymentStatus: 'PAID',
      price: { gt: 0 },
      updatedAt: { gte: cycle.periodStart, lt: cycle.periodEnd },
      partnerSettlementLine: null,
    },
    select: { id: true, price: true },
    orderBy: { updatedAt: 'asc' },
  })
  return rows.map((r: any) => ({ sourceId: r.id, grossPaise: BigInt(r.price) }))
}

/**
 * Generate (or return existing) DRAFT partner settlement for one cycle.
 * Idempotent on (partnerType, partner, cycleKey); a source row already
 * attached to any PartnerSettlementLine is never settled twice (unique
 * appointmentId/labOrderId is the DB backstop).
 */
export async function generatePartnerSettlement(
  input: {
    partnerType: PartnerType
    partnerId: string
    cycle?: SettlementCycle
    actorId?: string
  },
  dbOverride?: any,
): Promise<{ settlement: any; created: boolean }> {
  const db = dbOverride ?? (await loadDb())
  const cycle = input.cycle ?? previousCompletedCycle()
  const where = partnerWhere(input.partnerType, input.partnerId)

  const existing = await db.partnerSettlement.findFirst({
    where: { partnerType: input.partnerType, ...where, cycleKey: cycle.cycleKey },
  })
  if (existing) return { settlement: existing, created: false }

  const partner =
    input.partnerType === 'DOCTOR'
      ? await db.doctor.findUnique({
          where: { id: input.partnerId },
          select: { id: true, verificationStatus: true },
        })
      : await db.lab.findUnique({
          where: { id: input.partnerId },
          select: { id: true, verificationStatus: true },
        })
  if (!partner) {
    throw new PartnerSettlementError('PARTNER_NOT_FOUND', `${input.partnerType.toLowerCase()} not found`)
  }
  // Single-partner generation must enforce the same APPROVED gate the
  // bulk/system paths filter on — an unverified partner never accrues
  // a payable settlement.
  if (partner.verificationStatus !== 'APPROVED') {
    throw new PartnerSettlementError(
      'PARTNER_NOT_APPROVED',
      'Only an APPROVED partner can have a settlement generated. Verify the partner first.',
    )
  }

  const [rules, items] = await Promise.all([
    db.commissionRule.findMany({ where: { active: true } }),
    settleableItems(db, input.partnerType, input.partnerId, cycle),
  ])
  const computed = computePartnerSettlement({
    partnerType: input.partnerType,
    partnerId: input.partnerId,
    items,
    rules,
    at: cycle.periodEnd,
  })

  const settlement = await db.$transaction(async (tx: any) => {
    const created = await tx.partnerSettlement.create({
      data: {
        partnerType: input.partnerType,
        ...where,
        cycleKey: cycle.cycleKey,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        status: 'DRAFT',
        itemCount: computed.itemCount,
        grossPaise: computed.grossPaise,
        refundPaise: computed.refundPaise,
        commissionPaise: computed.commissionPaise,
        gstOnCommissionPaise: computed.gstOnCommissionPaise,
        tdsPaise: computed.tdsPaise,
        netPayablePaise: computed.netPayablePaise,
        generatedBy: input.actorId ?? null,
      },
    })
    if (computed.lines.length > 0) {
      await tx.partnerSettlementLine.createMany({
        data: computed.lines.map((l) => ({
          settlementId: created.id,
          ...(input.partnerType === 'DOCTOR'
            ? { appointmentId: l.sourceId }
            : { labOrderId: l.sourceId }),
          grossPaise: l.grossPaise,
          refundPaise: l.refundPaise,
          commissionPaise: l.commissionPaise,
          effectiveRateBps: l.effectiveRateBps,
        })),
      })
    }
    const entries = buildPartnerSettlementLedgerEntries(computed, created.id)
    if (entries.length > 0) {
      await tx.partnerPayoutLedgerEntry.createMany({
        data: entries.map((e) => ({
          settlementId: created.id,
          partnerType: input.partnerType,
          ...where,
          account: e.account,
          direction: e.direction,
          amountPaise: e.amountPaise,
          referenceType: e.referenceType ?? null,
          referenceId: e.referenceId ?? null,
          memo: e.memo ?? null,
        })),
      })
    }
    return created
  })
  return { settlement, created: true }
}

async function writePartnerPayoutLedgerAdjustment(
  tx: any,
  payout: any,
  desiredNetDebitPaise: bigint,
): Promise<void> {
  const existing = await tx.partnerPayoutLedgerEntry.findMany({ where: { payoutId: payout.id } })
  const entries = partnerPayoutLedgerAdjustmentEntries(
    existing.map((e: any) => ({
      account: e.account,
      direction: e.direction,
      amountPaise: BigInt(e.amountPaise),
    })),
    BigInt(payout.amountPaise),
    payout.id,
    desiredNetDebitPaise,
  )
  if (entries.length > 0) {
    await tx.partnerPayoutLedgerEntry.createMany({
      data: entries.map((e) => ({
        settlementId: payout.settlementId,
        payoutId: payout.id,
        partnerType: payout.partnerType,
        ...(payout.partnerType === 'DOCTOR' ? { doctorId: payout.doctorId } : { labId: payout.labId }),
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

export async function recordPartnerPayoutFailure(
  db: any,
  input: { payout: any; reason: string; status?: 'FAILED' | 'REVERSED' },
): Promise<any> {
  const toStatus = input.status ?? 'FAILED'
  return db.$transaction(async (tx: any) => {
    // CAS guard (shared state machine): PAID never downgrades to
    // FAILED, already-FAILED is an idempotent no-op, PAID -> REVERSED
    // restores the settlement to APPROVED.
    const fresh =
      (await tx.partnerPayout.findUnique({ where: { id: input.payout.id } })) ?? input.payout
    const plan = planPayoutFailureTransition(fresh.status, toStatus)
    if (plan.action === 'noop') return fresh
    const cas = await tx.partnerPayout.updateMany({
      where: { id: fresh.id, status: fresh.status },
      data: { status: plan.toStatus, failureReason: input.reason.slice(0, 500), paidAt: null },
    })
    if (cas.count === 0) {
      return (await tx.partnerPayout.findUnique({ where: { id: fresh.id } })) ?? fresh
    }
    await writePartnerPayoutLedgerAdjustment(tx, fresh, 0n)
    if (plan.settlementTo) {
      await tx.partnerSettlement.updateMany({
        where: { id: fresh.settlementId, status: 'PAID' },
        data: { status: plan.settlementTo },
      })
    }
    return { ...fresh, status: plan.toStatus, failureReason: input.reason.slice(0, 500), paidAt: null }
  })
}

/** Apply a provider payout status (same semantics as pharmacy payouts). */
export async function applyPartnerPayoutProviderStatus(
  db: any,
  input: { payout: any; providerStatus: string; providerRef?: string | null },
): Promise<{ payout: any; outcome: 'PAID' | 'PROCESSING' | 'FAILED' | 'UNKNOWN' }> {
  return db.$transaction(async (tx: any) => {
    const fresh =
      (await tx.partnerPayout.findUnique({ where: { id: input.payout.id } })) ?? input.payout
    const plan = planPayoutProviderTransition(fresh.status, input.providerStatus)
    // Unknown provider status / terminal conflict: strict no-op.
    if (plan.action === 'noop') return { payout: fresh, outcome: plan.outcome }
    const data: any = {
      status: plan.toStatus,
      providerRef: input.providerRef ?? fresh.providerRef ?? null,
    }
    if (plan.toStatus === 'PAID') {
      data.paidAt = new Date()
      data.failureReason = null
    } else if (plan.toStatus === 'PROCESSING') {
      data.failureReason = null
    } else {
      data.paidAt = null
      data.failureReason = `Provider payout ${(input.providerStatus || '').trim().toLowerCase()}`.slice(0, 500)
    }
    const cas = await tx.partnerPayout.updateMany({
      where: { id: fresh.id, status: fresh.status },
      data,
    })
    if (cas.count === 0) {
      const raced = (await tx.partnerPayout.findUnique({ where: { id: fresh.id } })) ?? fresh
      return { payout: raced, outcome: 'UNKNOWN' as const }
    }
    await writePartnerPayoutLedgerAdjustment(
      tx,
      fresh,
      plan.ledger === 'debit' ? BigInt(fresh.amountPaise) : 0n,
    )
    if (plan.settlementTo === 'PAID') {
      await tx.partnerSettlement.updateMany({
        where: { id: fresh.settlementId, status: { in: ['DRAFT', 'APPROVED'] } },
        data: { status: 'PAID' },
      })
    } else if (plan.settlementTo === 'APPROVED') {
      await tx.partnerSettlement.updateMany({
        where: { id: fresh.settlementId, status: 'PAID' },
        data: { status: 'APPROVED' },
      })
    }
    return { payout: { ...fresh, ...data }, outcome: plan.outcome }
  })
}

/**
 * Approve a DRAFT partner settlement and attempt its RazorpayX payout.
 * Fail-closed: no fund account / no provider config => settlement stays
 * APPROVED, payout FAILED with reason, ledger debit reversed. Retry
 * reuses the payout row + idempotency key.
 */
export type CreatePartnerPayoutFn = (args: {
  fundAccountId: string
  amountPaise: bigint
  idempotencyKey: string
  referenceId?: string
  narration?: string
  /** UPI for VPA fund accounts, IMPS for bank accounts. */
  mode?: 'IMPS' | 'UPI'
}) => Promise<{ id: string; status: string }>

export async function approveAndPayPartnerSettlement(
  input: { settlementId: string; actorId: string },
  deps: { db?: any; createPayout?: CreatePartnerPayoutFn } = {},
): Promise<{ settlement: any; payout: any }> {
  const db = deps.db ?? (await loadDb())
  const settlement = await db.partnerSettlement.findUnique({ where: { id: input.settlementId } })
  if (!settlement) throw new PartnerSettlementError('SETTLEMENT_NOT_FOUND', 'Partner settlement not found')
  if (settlement.status === 'PAID') {
    const payout = await db.partnerPayout.findUnique({ where: { settlementId: settlement.id } })
    return { settlement, payout }
  }
  if (settlement.status !== 'DRAFT' && settlement.status !== 'APPROVED') {
    throw new PartnerSettlementError(
      'SETTLEMENT_NOT_APPROVABLE',
      `Settlement in status ${settlement.status} cannot be approved/paid`,
    )
  }
  const amountPaise = BigInt(settlement.netPayablePaise)
  if (amountPaise <= 0n) {
    throw new PartnerSettlementError(
      'SETTLEMENT_NON_POSITIVE',
      'Net payable is zero or negative; nothing to pay out (resolve manually)',
    )
  }
  const partnerType = settlement.partnerType as PartnerType
  const partnerId = partnerType === 'DOCTOR' ? settlement.doctorId : settlement.labId
  const partnerSelect = {
    id: true,
    verificationStatus: true,
    razorpayxFundAccountId: true,
    payoutAccountType: true,
    payoutOnboardedBy: true,
    payoutOnboardedAt: true,
  }
  const partner =
    partnerType === 'DOCTOR'
      ? await db.doctor.findUnique({ where: { id: partnerId }, select: partnerSelect })
      : await db.lab.findUnique({ where: { id: partnerId }, select: partnerSelect })
  // A partner unverified/rejected after generation must not be paid.
  if (!partner || partner.verificationStatus !== 'APPROVED') {
    throw new PartnerSettlementError(
      'PARTNER_NOT_APPROVED',
      'Only an APPROVED partner can be paid. Verify the partner first; no payout was attempted.',
    )
  }
  // Maker-checker: whoever onboarded/replaced the money destination
  // cannot approve a payout to it during the cooling-off window.
  const mc = payoutOnboardingCoolingOffVerdict({
    actorId: input.actorId,
    onboardedBy: partner.payoutOnboardedBy,
    onboardedAt: partner.payoutOnboardedAt,
  })
  if (!mc.ok) throw new PartnerSettlementError(mc.code, mc.message)

  // CAS DRAFT -> APPROVED: a concurrent approve/reject cannot be
  // silently overwritten.
  let approved = settlement
  if (settlement.status !== 'APPROVED') {
    const cas = await db.partnerSettlement.updateMany({
      where: { id: settlement.id, status: 'DRAFT' },
      data: { status: 'APPROVED', approvedBy: input.actorId, approvedAt: new Date() },
    })
    if (cas.count === 0) {
      const fresh = await db.partnerSettlement.findUnique({ where: { id: settlement.id } })
      if (fresh?.status === 'PAID') {
        const payout = await db.partnerPayout.findUnique({ where: { settlementId: settlement.id } })
        return { settlement: fresh, payout }
      }
      if (fresh?.status !== 'APPROVED') {
        throw new PartnerSettlementError(
          'SETTLEMENT_NOT_APPROVABLE',
          `Settlement in status ${fresh?.status ?? 'UNKNOWN'} cannot be approved/paid`,
        )
      }
      approved = fresh
    } else {
      approved = { ...settlement, status: 'APPROVED', approvedBy: input.actorId }
    }
  }

  // Payout row: never reset a PAID/PROCESSING payout back to PENDING
  // (concurrent approve / retry race). Only PENDING/FAILED rows are
  // (re)armed, via CAS; creation races resolve to the existing row.
  let payout = await db.partnerPayout.findUnique({ where: { settlementId: settlement.id } })
  if (payout?.status === 'PAID') {
    return { settlement: approved, payout }
  }
  if (!payout) {
    try {
      payout = await db.partnerPayout.create({ data: {
          settlementId: settlement.id,
          partnerType,
          ...partnerWhere(partnerType, partnerId),
          amountPaise,
          status: 'PENDING',
          method: 'RAZORPAYX',
          idempotencyKey: `partner-payout:${settlement.id}`,
          initiatedBy: input.actorId,
        } })
    } catch (err) {
      if ((err as {code?:string})?.code !== 'P2002') throw err
      payout = await db.partnerPayout.findUnique({ where: { settlementId: settlement.id } })
      if (!payout || payout.status === 'PAID') {
        return { settlement: approved, payout }
      }
      if (payout.status !== 'PROCESSING' && payout.status !== 'PENDING') {
        throw new PartnerSettlementError(
          'PAYOUT_STATE_CONFLICT',
          'Payout was created concurrently; retry to attempt it.',
        )
      }
    }
  } else if (payout.status === 'PROCESSING') {
    // Do NOT reset to PENDING (that downgrade cleared the in-flight
    // state); fall through and re-call the provider with the SAME
    // idempotency key, which returns the same payout — this is how a
    // stuck PROCESSING payout resolves on retry. The CAS apply below
    // guards the resulting transition.
  } else {
    // Only PENDING/FAILED rows are (re)armed, via CAS.
    const cas = await db.partnerPayout.updateMany({
      where: { id: payout.id, status: { in: ['PENDING', 'FAILED'] } },
      data: { status: 'PENDING', failureReason: null, initiatedBy: input.actorId },
    })
    if (cas.count === 0) {
      const fresh = await db.partnerPayout.findUnique({ where: { settlementId: settlement.id } })
      if (fresh?.status === 'PAID') {
        return { settlement: approved, payout: fresh }
      }
      if (fresh?.status !== 'PROCESSING') {
        throw new PartnerSettlementError(
          'PAYOUT_STATE_CONFLICT',
          'Payout state changed concurrently; check the payout record before retrying.',
        )
      }
      payout = fresh
    } else {
      payout = { ...payout, status: 'PENDING', failureReason: null, initiatedBy: input.actorId }
    }
  }

  const failPayout = async (reason: string): Promise<never> => {
    await recordPartnerPayoutFailure(db, { payout, reason })
    throw new PartnerSettlementError('PAYOUT_FAILED', reason)
  }

  if (!partner?.razorpayxFundAccountId) {
    await failPayout(
      'Partner has no RazorpayX fund account on file; onboard the payout account first. Payout not attempted.',
    )
  }

  const createPayout =
    deps.createPayout ??
    (async (args: Parameters<CreatePartnerPayoutFn>[0]) => {
      const { createRazorpayXPayout } = await import('@/lib/payments/razorpayx')
      return createRazorpayXPayout(args)
    })
  let providerResult: { id: string; status: string }
  try {
    providerResult = await createPayout({
      fundAccountId: partner.razorpayxFundAccountId,
      amountPaise,
      idempotencyKey: payout.idempotencyKey,
      referenceId: settlement.id,
      narration: `Settlement ${settlement.cycleKey}`,
      // VPA fund accounts must be paid over UPI, bank over IMPS —
      // IMPS to a VPA fund account is rejected by RazorpayX.
      mode: payoutModeForAccountType(partner.payoutAccountType),
    })
  } catch (err) {
    await failPayout((err instanceof Error ? err.message : '') || 'RazorpayX payout failed')
    throw err // unreachable
  }

  const { payout: updatedPayout, outcome } = await applyPartnerPayoutProviderStatus(db, {
    payout,
    providerStatus: providerResult!.status,
    providerRef: providerResult!.id,
  })
  if (outcome === 'FAILED') {
    throw new PartnerSettlementError(
      'PAYOUT_FAILED',
      `RazorpayX payout ${providerResult!.status}; ledger debit reversed`,
    )
  }
  const finalSettlement = await db.partnerSettlement.findUnique({ where: { id: settlement.id } })
  return { settlement: finalSettlement ?? approved, payout: updatedPayout }
}

/** Reconcile stuck PROCESSING partner payouts against the provider (cron). */
export async function syncProcessingPartnerPayouts(
  db: any,
  input: {
    fetchPayout: (providerRef: string) => Promise<{ id: string; status: string }>
    limit?: number
  },
): Promise<{ checked: number; paid: number; failed: number; processing: number; unknown: number; errors: number }> {
  const payouts = await db.partnerPayout.findMany({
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
      const { outcome } = await applyPartnerPayoutProviderStatus(db, {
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

/** Ledger-backed earnings for one doctor/lab (no mock numbers). */
export async function getPartnerEarnings(
  partnerType: PartnerType,
  partnerId: string,
  dbOverride?: any,
) {
  const db = dbOverride ?? (await loadDb())
  const where = partnerWhere(partnerType, partnerId)
  const [settlements, payouts, ledgerEntries, rules] = await Promise.all([
    db.partnerSettlement.findMany({
      where: { partnerType, ...where },
      orderBy: { periodStart: 'desc' },
      take: 52,
    }),
    db.partnerPayout.findMany({
      where: { partnerType, ...where },
      orderBy: { createdAt: 'desc' },
      take: 52,
    }),
    db.partnerPayoutLedgerEntry.findMany({ where: { partnerType, ...where } }),
    db.commissionRule.findMany({ where: { active: true } }),
  ])

  let payableBalancePaise = 0n
  for (const e of ledgerEntries) {
    if (e.account !== 'PARTNER_PAYABLE') continue
    payableBalancePaise += e.direction === 'CREDIT' ? BigInt(e.amountPaise) : -BigInt(e.amountPaise)
  }
  const paidOutPaise = payouts
    .filter((p: any) => p.status === 'PAID')
    .reduce((s: bigint, p: any) => s + BigInt(p.amountPaise), 0n)

  // Unsettled = PAID + completed, not yet in any settlement (all cycles).
  const unsettledItems =
    partnerType === 'DOCTOR'
      ? (
          await db.appointment.findMany({
            where: {
              doctorId: partnerId,
              status: 'COMPLETED',
              paymentStatus: 'PAID',
              fee: { gt: 0 },
              partnerSettlementLine: null,
            },
            select: { id: true, fee: true },
          })
        ).map((r: any) => ({ sourceId: r.id, grossPaise: BigInt(r.fee) }))
      : (
          await db.labOrder.findMany({
            where: {
              labId: partnerId,
              status: { in: ['REPORT_READY', 'DELIVERED'] },
              paymentStatus: 'PAID',
              price: { gt: 0 },
              partnerSettlementLine: null,
            },
            select: { id: true, price: true },
          })
        ).map((r: any) => ({ sourceId: r.id, grossPaise: BigInt(r.price) }))
  const unsettled = computePartnerSettlement({ partnerType, partnerId, items: unsettledItems, rules })

  return {
    payableBalancePaise,
    paidOutPaise,
    lifetimeGrossPaise: settlements.reduce((s: bigint, x: any) => s + BigInt(x.grossPaise), 0n),
    lifetimeCommissionPaise: settlements.reduce(
      (s: bigint, x: any) => s + BigInt(x.commissionPaise),
      0n,
    ),
    lifetimeNetPayablePaise: settlements.reduce(
      (s: bigint, x: any) => s + BigInt(x.netPayablePaise),
      0n,
    ),
    unsettled: {
      itemCount: unsettled.itemCount,
      grossPaise: unsettled.grossPaise,
      estimatedCommissionPaise: unsettled.commissionPaise,
      estimatedNetPayablePaise: unsettled.netPayablePaise,
    },
    settlements,
    payouts,
  }
}
