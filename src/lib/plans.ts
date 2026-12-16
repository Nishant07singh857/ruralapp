// Plan catalogue + feature gating (90-day business phase, partition B).
//
// Single source of truth for FREE / PATIENT_CARE / PHARMACY_PRO /
// DOCTOR_PRO: prices (BigInt paise), role eligibility and the feature
// matrix. Server-side gate: requireFeature(userId, feature) resolves the
// user's Subscription rows into entitlements and returns either ok or a
// 402 upgrade payload the route can return verbatim. Never trust a
// client-supplied plan/feature claim — entitlement comes only from DB rows.
//
// Entitlement window (mirrors subscription-lifecycle.ts):
//   ACTIVE     -> entitled until expiresAt (null expiresAt = NOT entitled:
//                 a paid period always has an end; null means unpaid/legacy)
//   CANCELLED  -> entitled until expiresAt (cancel-at-period-end keeps
//                 access for the paid period; status flips only at end)
//   PAST_DUE   -> entitled during the dunning grace window only
//                 (graceEndsAt, else expiresAt + GRACE_DAYS)
//   EXPIRED / PAUSED / anything else -> not entitled
//
// This module is dependency-free (db is injected / lazily imported) so the
// matrix + entitlement math unit-test without Prisma or env keys.

export const GRACE_DAYS = 7

export type PlanId = 'FREE' | 'PATIENT_CARE' | 'PHARMACY_PRO' | 'DOCTOR_PRO'
export type PaymentCycle = 'MONTHLY' | 'YEARLY'

export type Feature =
  // patient
  | 'patient.care_plan'
  | 'patient.family_caregiver'
  | 'patient.refill_reminders'
  // pharmacy
  | 'pharmacy.forecast'
  | 'pharmacy.analytics'
  | 'pharmacy.crm'
  | 'pharmacy.exports'
  // doctor
  | 'doctor.analytics'
  | 'doctor.appointment_reminders'
  | 'doctor.patient_workflow'
  | 'doctor.owned_labs'

export interface PlanDef {
  id: PlanId
  /** Roles that may subscribe (FREE is implicit for everyone). */
  roles: string[]
  monthlyPaise: bigint
  yearlyPaise: bigint
  features: Feature[]
  /** Human labels for catalogue responses (legacy `features` string list). */
  featureLabels: string[]
}

export const PLANS: Record<PlanId, PlanDef> = {
  FREE: {
    id: 'FREE',
    roles: ['PATIENT', 'FAMILY_MEMBER', 'DOCTOR', 'PHARMACIST', 'PHARMACY_ADMIN', 'DELIVERY_PARTNER'],
    monthlyPaise: 0n,
    yearlyPaise: 0n,
    features: ['patient.refill_reminders'],
    featureLabels: ['Medicine search & ordering', 'Refill reminders'],
  },
  PATIENT_CARE: {
    id: 'PATIENT_CARE',
    roles: ['PATIENT'],
    monthlyPaise: 9900n, // Rs 99
    yearlyPaise: 99900n, // Rs 999
    features: ['patient.care_plan', 'patient.family_caregiver', 'patient.refill_reminders'],
    featureLabels: [
      'Chronic care plan (refill + lab + consult schedule)',
      'Family caregiver access (with your consent)',
      'Refill reminders',
      'Adherence tracking',
    ],
  },
  PHARMACY_PRO: {
    id: 'PHARMACY_PRO',
    roles: ['PHARMACY_ADMIN', 'PHARMACIST'],
    monthlyPaise: 49900n, // Rs 499 (unchanged from existing catalogue)
    yearlyPaise: 499900n, // Rs 4,999
    features: ['pharmacy.forecast', 'pharmacy.analytics', 'pharmacy.crm', 'pharmacy.exports'],
    featureLabels: [
      'Advanced inventory',
      'Analytics dashboard',
      'Demand prediction (AI)',
      'CRM (customer history)',
      'Reports & exports',
      'Priority support',
    ],
  },
  DOCTOR_PRO: {
    id: 'DOCTOR_PRO',
    roles: ['DOCTOR'],
    monthlyPaise: 29900n, // Rs 299 (unchanged from existing catalogue)
    yearlyPaise: 299900n, // Rs 2,999
    features: [
      'doctor.analytics',
      'doctor.appointment_reminders',
      'doctor.patient_workflow',
      'doctor.owned_labs',
    ],
    featureLabels: [
      'Appointment management',
      'Prescription management',
      'Patient workflow tools',
      'Analytics',
      'Appointment reminders',
      'Owned labs',
    ],
  },
}

export const PAID_PLAN_IDS: PlanId[] = ['PATIENT_CARE', 'PHARMACY_PRO', 'DOCTOR_PRO']

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && value in PLANS
}

export function planPricePaise(plan: PlanId, cycle: PaymentCycle): bigint {
  return cycle === 'YEARLY' ? PLANS[plan].yearlyPaise : PLANS[plan].monthlyPaise
}

/** Cheapest paid plan that unlocks a feature, or FREE if it is free. */
export function requiredPlanFor(feature: Feature): PlanId {
  if (PLANS.FREE.features.includes(feature)) return 'FREE'
  for (const id of PAID_PLAN_IDS) {
    if (PLANS[id].features.includes(feature)) return id
  }
  return 'FREE'
}

export function planHasFeature(plan: string, feature: Feature): boolean {
  return isPlanId(plan) && PLANS[plan].features.includes(feature)
}

// ---------- Entitlement resolution (pure) ----------

export interface SubscriptionLike {
  plan: string
  status: string
  expiresAt?: Date | string | null
  graceEndsAt?: Date | string | null
  cancelAtPeriodEnd?: boolean | null
}

const toTime = (v: Date | string | null | undefined): number | null => {
  if (v == null) return null
  const t = new Date(v).getTime()
  return Number.isFinite(t) ? t : null
}

/** Is this subscription row currently granting its plan's features? */
export function subscriptionEntitles(sub: SubscriptionLike, now: Date = new Date()): boolean {
  const nowMs = now.getTime()
  const expiresMs = toTime(sub.expiresAt)
  switch (sub.status) {
    case 'ACTIVE':
    case 'CANCELLED': // cancel-at-period-end: paid period still runs
      return expiresMs != null && expiresMs > nowMs
    case 'PAST_DUE': {
      const graceMs =
        toTime(sub.graceEndsAt) ??
        (expiresMs == null ? null : expiresMs + GRACE_DAYS * 86400_000)
      // No period end recorded (awaiting first payment) -> never entitled.
      return expiresMs != null && graceMs != null && graceMs > nowMs
    }
    default:
      return false
  }
}

/** Effective plan for a set of subscription rows (FREE when none entitle). */
export function effectivePlan(subs: SubscriptionLike[], now: Date = new Date()): PlanId {
  // Prefer a paid entitled plan; if several, the one expiring latest wins
  // (deterministic, and matches "current" selection in the list route).
  let best: { plan: PlanId; expiresMs: number } | null = null
  for (const sub of subs || []) {
    if (!isPlanId(sub.plan) || sub.plan === 'FREE') continue
    if (!subscriptionEntitles(sub, now)) continue
    const expiresMs = toTime(sub.expiresAt) ?? 0 // entitled rows always have expiresAt
    if (!best || expiresMs > best.expiresMs) best = { plan: sub.plan, expiresMs }
  }
  return best?.plan ?? 'FREE'
}

export function hasFeature(
  subs: SubscriptionLike[],
  feature: Feature,
  now: Date = new Date(),
): boolean {
  if (PLANS.FREE.features.includes(feature)) return true
  return (subs || []).some(
    (s) => planHasFeature(s.plan, feature) && subscriptionEntitles(s, now),
  )
}

// ---------- Server gate ----------

export interface GateOk {
  ok: true
  plan: PlanId
  feature: Feature
}

export interface GateDenied {
  ok: false
  /** 402 Payment Required — route returns this verbatim. */
  status: 402
  feature: Feature
  currentPlan: PlanId
  requiredPlan: PlanId
  body: {
    success: false
    error: {
      code: 'PLAN_UPGRADE_REQUIRED'
      message: string
      feature: Feature
      currentPlan: PlanId
      requiredPlan: PlanId
      upgrade: {
        plan: PlanId
        monthlyPaise: number
        yearlyPaise: number
        subscribePath: string
      }
    }
  }
}

export type GateResult = GateOk | GateDenied

export function upgradeDenied(
  feature: Feature,
  currentPlan: PlanId,
): GateDenied {
  const requiredPlan = requiredPlanFor(feature)
  const def = PLANS[requiredPlan]
  return {
    ok: false,
    status: 402,
    feature,
    currentPlan,
    requiredPlan,
    body: {
      success: false,
      error: {
        code: 'PLAN_UPGRADE_REQUIRED',
        message: `This feature needs the ${requiredPlan} plan. Please upgrade to continue.`,
        feature,
        currentPlan,
        requiredPlan,
        upgrade: {
          plan: requiredPlan,
          monthlyPaise: Number(def.monthlyPaise),
          yearlyPaise: Number(def.yearlyPaise),
          subscribePath: '/api/v1/subscriptions',
        },
      },
    },
  }
}

/**
 * Server-side feature gate. Usage in a route handler:
 *
 *   const gate = await requireFeature(session.userId, 'pharmacy.forecast', { role: session.role })
 *   if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })
 *
 * ADMIN/SUPER_ADMIN bypass (support/ops). `db` is injectable for tests;
 * by default the shared Prisma client is lazily imported so importing this
 * module never instantiates Prisma.
 */
export async function requireFeature(
  userId: string,
  feature: Feature,
  opts: { db?: any; role?: string; now?: Date } = {},
): Promise<GateResult> {
  if (opts.role === 'ADMIN' || opts.role === 'SUPER_ADMIN') {
    return { ok: true, plan: requiredPlanFor(feature), feature }
  }
  if (PLANS.FREE.features.includes(feature)) {
    return { ok: true, plan: 'FREE', feature }
  }
  const db = opts.db ?? (await import('@/lib/db')).db
  const subs: SubscriptionLike[] = await db.subscription.findMany({
    where: { userId, status: { in: ['ACTIVE', 'CANCELLED', 'PAST_DUE'] } },
    select: { plan: true, status: true, expiresAt: true },
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  // graceEndsAt/cancelAtPeriodEnd arrive with the 90-day schema migration;
  // selecting only pre-existing columns keeps this correct before and after
  // (PAST_DUE grace then derives from expiresAt + GRACE_DAYS).
  const now = opts.now ?? new Date()
  if (hasFeature(subs, feature, now)) {
    return { ok: true, plan: effectivePlan(subs, now), feature }
  }
  return upgradeDenied(feature, effectivePlan(subs, now))
}

/** Catalogue payload for GET /subscriptions (paise numbers, legacy fields). */
export function planCatalogue() {
  return Object.fromEntries(
    PAID_PLAN_IDS.map((id) => {
      const p = PLANS[id]
      return [
        id,
        {
          monthlyPaise: Number(p.monthlyPaise),
          yearlyPaise: Number(p.yearlyPaise),
          monthly: Number(p.monthlyPaise), // paise (legacy field name)
          yearly: Number(p.yearlyPaise), // paise (legacy field name)
          features: p.featureLabels,
          featureKeys: p.features,
          roles: p.roles,
        },
      ]
    }),
  )
}
