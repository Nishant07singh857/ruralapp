// Unit economics (90-day partition F) — pure, no DB, no env reads except
// through costAssumptionsFromEnv(). All money is PAISE (integers).
//
// Honesty rules:
// - Every unit cost is an ASSUMPTION until a vendor invoice replaces it.
//   Defaults below are labelled assumptions, not vendor quotes; each one is
//   overridable via a COST_* env var (see docs/COST_MODEL.md).
// - Per-order figures are null when there are 0 orders in the window
//   (never a fabricated ₹0/order or divide-by-zero percentage).
// - Counts the platform does not instrument yet (OTP SMS, WhatsApp, AI,
//   Maps calls) must be passed as 0 by the caller AND listed in
//   `excludedLines` so the UI can say "excluded: not instrumented"
//   instead of silently understating cost.

export interface CostAssumptions {
  /** Paise per OTP SMS (MSG91). ASSUMPTION. */
  smsPerOtpPaise: number
  /** Paise per WhatsApp utility message. ASSUMPTION. */
  whatsappPerMsgPaise: number
  /** Payment gateway fee, basis points of online-paid amount (Razorpay). ASSUMPTION (incl. GST). */
  razorpayBps: number
  /** Payment gateway fixed fee per successful online payment, paise. ASSUMPTION. */
  razorpayFixedPaise: number
  /** Paise per AI call (OCR / match / voice / forecast). ASSUMPTION. */
  aiPerCallPaise: number
  /** Paise per Maps/geocoding call. ASSUMPTION. (App uses haversine today; count is 0.) */
  mapsPerCallPaise: number
  /** Fixed monthly hosting (app servers), paise/month. ASSUMPTION. */
  hostingMonthlyPaise: number
  /** Fixed monthly database + Redis, paise/month. ASSUMPTION. */
  dbMonthlyPaise: number
  /** Fixed monthly Sentry, paise/month. ASSUMPTION. */
  sentryMonthlyPaise: number
  /** Fixed monthly object storage + CDN + backups, paise/month. ASSUMPTION. */
  storageCdnMonthlyPaise: number
}

export const DEFAULT_COST_ASSUMPTIONS: CostAssumptions = {
  smsPerOtpPaise: 25, // ₹0.25 / OTP SMS
  whatsappPerMsgPaise: 80, // ₹0.80 / utility message
  razorpayBps: 236, // 2.36% (2% + GST) of online-paid amount
  razorpayFixedPaise: 0,
  aiPerCallPaise: 150, // ₹1.50 / call
  mapsPerCallPaise: 50, // ₹0.50 / call
  hostingMonthlyPaise: 400_000, // ₹4,000 / month
  dbMonthlyPaise: 250_000, // ₹2,500 / month
  sentryMonthlyPaise: 260_000, // ₹2,600 / month
  storageCdnMonthlyPaise: 100_000, // ₹1,000 / month
}

/** Env var name per assumption key, for docs + admin display. */
export const COST_ENV_VARS: Record<keyof CostAssumptions, string> = {
  smsPerOtpPaise: 'COST_SMS_PER_OTP_PAISE',
  whatsappPerMsgPaise: 'COST_WHATSAPP_PER_MSG_PAISE',
  razorpayBps: 'COST_RAZORPAY_BPS',
  razorpayFixedPaise: 'COST_RAZORPAY_FIXED_PAISE',
  aiPerCallPaise: 'COST_AI_PER_CALL_PAISE',
  mapsPerCallPaise: 'COST_MAPS_PER_CALL_PAISE',
  hostingMonthlyPaise: 'COST_HOSTING_MONTHLY_PAISE',
  dbMonthlyPaise: 'COST_DB_MONTHLY_PAISE',
  sentryMonthlyPaise: 'COST_SENTRY_MONTHLY_PAISE',
  storageCdnMonthlyPaise: 'COST_STORAGE_CDN_MONTHLY_PAISE',
}

function parseNonNegativeInt(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') return null
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.trunc(n)
}

/**
 * Build assumptions from env, falling back to the labelled defaults for
 * anything unset/invalid. Pure: pass process.env at the call site.
 */
export function costAssumptionsFromEnv(
  env: Record<string, string | undefined>,
): { assumptions: CostAssumptions; overridden: (keyof CostAssumptions)[] } {
  const assumptions = { ...DEFAULT_COST_ASSUMPTIONS }
  const overridden: (keyof CostAssumptions)[] = []
  for (const key of Object.keys(COST_ENV_VARS) as (keyof CostAssumptions)[]) {
    const parsed = parseNonNegativeInt(env[COST_ENV_VARS[key]])
    if (parsed != null) {
      assumptions[key] = parsed
      overridden.push(key)
    }
  }
  return { assumptions, overridden }
}

export interface UnitEconomicsAggregates {
  ordersCount: number
  deliveredCount: number
  /** Sum of Order.totalAmount in window, paise. */
  gmvPaise: bigint | number
  /** Sum of Order.platformFee in window, paise. */
  platformFeePaise: bigint | number
  /** Sum of Order.deliveryFee in window, paise. */
  deliveryFeePaise: bigint | number
  /** Sum of successful non-COD Payment.amount in window, paise. */
  onlinePaidPaise: bigint | number
  onlinePaymentsCount: number
  codPaymentsCount: number
  otpSmsCount: number
  whatsappCount: number
  aiCallsCount: number
  mapsCallsCount: number
  /** Wallet ledger in window: signed sums by direction (paise, credits > 0, debits < 0 as stored). */
  walletCreditsPaise: bigint | number
  walletDebitsPaise: bigint | number
  walletRefundsPaise: bigint | number
  walletTransactionsCount: number
}

export interface CostLine {
  key: string
  label: string
  kind: 'variable' | 'fixed-allocated'
  paise: number
  /** Human-readable basis, e.g. "120 × ₹0.25 (assumption)". */
  basis: string
}

export interface UnitEconomics {
  windowDays: number
  ordersCount: number
  deliveredCount: number
  gmvPaise: number
  /** Platform + delivery fees: what the platform actually earns per order. */
  revenuePaise: number
  variableCostPaise: number
  fixedAllocatedPaise: number
  totalCostPaise: number
  contributionPaise: number
  costLines: CostLine[]
  /** Lines the caller could not instrument; excluded from totals, named for the UI. */
  excludedLines: string[]
  perOrder: { revenuePaise: number; costPaise: number; contributionPaise: number } | null
  perDeliveredOrder: { revenuePaise: number; costPaise: number; contributionPaise: number } | null
  /** Contribution as % of revenue; null when revenue is 0. */
  contributionMarginPct: number | null
  /**
   * Orders/month needed for variable contribution to cover fixed monthly
   * cost, at this window's per-order variable contribution.
   * null when per-order variable contribution <= 0 or there are no orders.
   */
  breakEvenOrdersPerMonth: number | null
  wallet: {
    creditsPaise: number
    debitsPaise: number
    refundsPaise: number
    netPaise: number
    transactionsCount: number
  }
  assumptions: CostAssumptions
}

const num = (v: bigint | number): number => Number(v)
const bpsOf = (paise: number, bps: number): number =>
  Number((BigInt(Math.trunc(paise)) * BigInt(Math.trunc(bps))) / 10_000n)

export function computeUnitEconomics(
  agg: UnitEconomicsAggregates,
  assumptions: CostAssumptions = DEFAULT_COST_ASSUMPTIONS,
  windowDays = 30,
  excludedLines: string[] = [],
): UnitEconomics {
  const days = Math.max(1, Math.trunc(windowDays) || 30)
  const gmvPaise = num(agg.gmvPaise)
  const revenuePaise = num(agg.platformFeePaise) + num(agg.deliveryFeePaise)

  const gatewayPaise =
    bpsOf(num(agg.onlinePaidPaise), assumptions.razorpayBps) +
    agg.onlinePaymentsCount * assumptions.razorpayFixedPaise
  const smsPaise = agg.otpSmsCount * assumptions.smsPerOtpPaise
  const whatsappPaise = agg.whatsappCount * assumptions.whatsappPerMsgPaise
  const aiPaise = agg.aiCallsCount * assumptions.aiPerCallPaise
  const mapsPaise = agg.mapsCallsCount * assumptions.mapsPerCallPaise

  const fixedMonthly =
    assumptions.hostingMonthlyPaise +
    assumptions.dbMonthlyPaise +
    assumptions.sentryMonthlyPaise +
    assumptions.storageCdnMonthlyPaise
  const alloc = (monthly: number) => Math.round((monthly * days) / 30)

  const costLines: CostLine[] = [
    {
      key: 'payment-gateway',
      label: 'Payment gateway (Razorpay)',
      kind: 'variable',
      paise: gatewayPaise,
      basis: `${(assumptions.razorpayBps / 100).toFixed(2)}% of online-paid + ${agg.onlinePaymentsCount} × fixed (assumption)`,
    },
    {
      key: 'sms-otp',
      label: 'OTP SMS (MSG91)',
      kind: 'variable',
      paise: smsPaise,
      basis: `${agg.otpSmsCount} × ${assumptions.smsPerOtpPaise} paise (assumption)`,
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp messages',
      kind: 'variable',
      paise: whatsappPaise,
      basis: `${agg.whatsappCount} × ${assumptions.whatsappPerMsgPaise} paise (assumption)`,
    },
    {
      key: 'ai',
      label: 'AI calls (OCR/match/voice)',
      kind: 'variable',
      paise: aiPaise,
      basis: `${agg.aiCallsCount} × ${assumptions.aiPerCallPaise} paise (assumption)`,
    },
    {
      key: 'maps',
      label: 'Maps / geocoding',
      kind: 'variable',
      paise: mapsPaise,
      basis: `${agg.mapsCallsCount} × ${assumptions.mapsPerCallPaise} paise (assumption)`,
    },
    {
      key: 'hosting',
      label: 'Hosting (allocated)',
      kind: 'fixed-allocated',
      paise: alloc(assumptions.hostingMonthlyPaise),
      basis: `${assumptions.hostingMonthlyPaise} paise/month × ${days}/30 (assumption)`,
    },
    {
      key: 'database',
      label: 'Database + Redis (allocated)',
      kind: 'fixed-allocated',
      paise: alloc(assumptions.dbMonthlyPaise),
      basis: `${assumptions.dbMonthlyPaise} paise/month × ${days}/30 (assumption)`,
    },
    {
      key: 'sentry',
      label: 'Sentry (allocated)',
      kind: 'fixed-allocated',
      paise: alloc(assumptions.sentryMonthlyPaise),
      basis: `${assumptions.sentryMonthlyPaise} paise/month × ${days}/30 (assumption)`,
    },
    {
      key: 'storage-cdn',
      label: 'Storage + CDN + backups (allocated)',
      kind: 'fixed-allocated',
      paise: alloc(assumptions.storageCdnMonthlyPaise),
      basis: `${assumptions.storageCdnMonthlyPaise} paise/month × ${days}/30 (assumption)`,
    },
  ]

  const variableCostPaise = costLines
    .filter((l) => l.kind === 'variable')
    .reduce((s, l) => s + l.paise, 0)
  const fixedAllocatedPaise = costLines
    .filter((l) => l.kind === 'fixed-allocated')
    .reduce((s, l) => s + l.paise, 0)
  const totalCostPaise = variableCostPaise + fixedAllocatedPaise
  const contributionPaise = revenuePaise - totalCostPaise

  const per = (count: number) =>
    count > 0
      ? {
          revenuePaise: Math.round(revenuePaise / count),
          costPaise: Math.round(totalCostPaise / count),
          contributionPaise: Math.round(contributionPaise / count),
        }
      : null

  const variableContributionPerOrder =
    agg.ordersCount > 0 ? (revenuePaise - variableCostPaise) / agg.ordersCount : 0
  const breakEvenOrdersPerMonth =
    agg.ordersCount > 0 && variableContributionPerOrder > 0
      ? Math.ceil(fixedMonthly / variableContributionPerOrder)
      : null

  const walletCredits = num(agg.walletCreditsPaise)
  const walletDebits = num(agg.walletDebitsPaise)

  return {
    windowDays: days,
    ordersCount: agg.ordersCount,
    deliveredCount: agg.deliveredCount,
    gmvPaise,
    revenuePaise,
    variableCostPaise,
    fixedAllocatedPaise,
    totalCostPaise,
    contributionPaise,
    costLines,
    excludedLines,
    perOrder: per(agg.ordersCount),
    perDeliveredOrder: per(agg.deliveredCount),
    contributionMarginPct:
      revenuePaise > 0 ? Math.round((contributionPaise / revenuePaise) * 1000) / 10 : null,
    breakEvenOrdersPerMonth,
    wallet: {
      creditsPaise: walletCredits,
      debitsPaise: walletDebits,
      refundsPaise: num(agg.walletRefundsPaise),
      netPaise: walletCredits + walletDebits,
      transactionsCount: agg.walletTransactionsCount,
    },
    assumptions,
  }
}
