// Patient care plan (90-day business phase, partition B): chronic
// conditions with a refill + lab + consult schedule, adherence math, and
// family-caregiver access gated on recorded consent.
//
// Pure schedule/adherence logic + db-injected consent check (no DB import,
// same pattern as refill.ts) so everything unit-tests without Prisma.
// Models coded against (see ~/workspace/ruralapp-90d-parts/B-care.md):
//   CarePlan, CarePlanItem, CarePlanItemCompletion (new), plus existing
//   Consent / FamilyMemberAccess for caregiver access.
//
// Caregiver rule (fail closed): a non-owner may READ a patient's care plan
// only with an ACTIVE, unrevoked, unexpired Consent row naming them as
// grantee (granteeType FAMILY_MEMBER, scope CARE_PLAN / HEALTH_RECORDS /
// ALL). FamilyMemberAccess alone does NOT grant login access today because
// FamilyMember has no userId link to an account — it is checked only as a
// secondary signal when a FamilyMember row id equals the requester id
// (never true for real cuids vs user ids, kept explicit so the coordinator
// sees the gap; schema need recorded in B-care.md). Mutations are
// owner-only regardless of consent.

export const CARE_ITEM_TYPES = ['REFILL', 'LAB', 'CONSULT', 'MEDICATION', 'OTHER'] as const
export type CareItemType = (typeof CARE_ITEM_TYPES)[number]

export const CARE_PLAN_STATUSES = ['ACTIVE', 'PAUSED', 'COMPLETED', 'ARCHIVED'] as const
export const CARE_ITEM_STATUSES = ['ACTIVE', 'PAUSED', 'COMPLETED'] as const
export const COMPLETION_STATUSES = ['DONE', 'MISSED', 'SKIPPED'] as const

/** Common chronic conditions (free-text also allowed; list is for UI chips). */
export const CHRONIC_CONDITIONS = [
  'DIABETES', 'HYPERTENSION', 'THYROID', 'ASTHMA', 'COPD', 'HEART_DISEASE',
  'KIDNEY_DISEASE', 'ARTHRITIS', 'EPILEPSY', 'CHOLESTEROL', 'OTHER',
] as const

export const MIN_INTERVAL_DAYS = 1
export const MAX_INTERVAL_DAYS = 365
export const DEFAULT_REMINDER_LEAD_DAYS = 3

const DAY_MS = 86400_000
const clampInterval = (n: number) =>
  Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_INTERVAL_DAYS, Math.round(n) || 30))

export interface CareItemLike {
  type: string
  intervalDays: number
  startAt: Date | string
  endAt?: Date | string | null
  lastDoneAt?: Date | string | null
  status?: string
  reminderLeadDays?: number | null
}

const toMs = (v: Date | string | null | undefined): number | null => {
  if (v == null) return null
  const t = new Date(v).getTime()
  return Number.isFinite(t) ? t : null
}

/**
 * Next due date for a schedule item. Anchored cadence: occurrences are
 * startAt + k*intervalDays. Next due is the first occurrence strictly
 * after lastDoneAt (or startAt itself when nothing done yet) — an overdue
 * occurrence stays the next due (never silently skipped), so overdueDays
 * keeps growing until the patient acts. Returns null when the item is
 * not ACTIVE or the next occurrence falls after endAt.
 */
export function computeItemNextDue(item: CareItemLike): Date | null {
  if (item.status && item.status !== 'ACTIVE') return null
  const startMs = toMs(item.startAt)
  if (startMs == null) return null
  const intervalMs = clampInterval(item.intervalDays) * DAY_MS
  const lastDoneMs = toMs(item.lastDoneAt)
  let nextMs = startMs
  if (lastDoneMs != null && lastDoneMs >= startMs) {
    const k = Math.floor((lastDoneMs - startMs) / intervalMs) + 1
    nextMs = startMs + k * intervalMs
  }
  const endMs = toMs(item.endAt)
  if (endMs != null && nextMs > endMs) return null
  return new Date(nextMs)
}

export interface ItemDueState {
  nextDueAt: Date | null
  /** Whole days past due (0 when not overdue / no next due). */
  overdueDays: number
  /** Due within the reminder lead window (incl. overdue). */
  reminderDue: boolean
  dueToday: boolean
}

export function itemDueState(item: CareItemLike, now: Date = new Date()): ItemDueState {
  const nextDueAt = computeItemNextDue(item)
  if (!nextDueAt) return { nextDueAt: null, overdueDays: 0, reminderDue: false, dueToday: false }
  const diffMs = now.getTime() - nextDueAt.getTime()
  const leadDays = item.reminderLeadDays ?? DEFAULT_REMINDER_LEAD_DAYS
  return {
    nextDueAt,
    overdueDays: diffMs > 0 ? Math.floor(diffMs / DAY_MS) : 0,
    reminderDue: diffMs >= -leadDays * DAY_MS,
    dueToday: Math.abs(diffMs) < DAY_MS && diffMs >= -DAY_MS,
  }
}

/** All anchored occurrences of an item inside [from, to] (inclusive). */
export function occurrencesBetween(item: CareItemLike, from: Date, to: Date): Date[] {
  const startMs = toMs(item.startAt)
  if (startMs == null) return []
  const intervalMs = clampInterval(item.intervalDays) * DAY_MS
  const endMs = Math.min(to.getTime(), toMs(item.endAt) ?? to.getTime())
  const out: Date[] = []
  let k = Math.max(0, Math.ceil((from.getTime() - startMs) / intervalMs))
  for (let t = startMs + k * intervalMs; t <= endMs; t += intervalMs, k++) {
    if (t >= from.getTime()) out.push(new Date(t))
    if (out.length > 1000) break // hard bound, interval >= 1d so ~3y max
  }
  return out
}

export interface CompletionLike {
  dueAt: Date | string
  status: string // DONE | MISSED | SKIPPED
  completedAt?: Date | string | null
}

export interface Adherence {
  expected: number
  done: number
  missed: number
  skipped: number
  /** done / (expected - skipped), 0..1; null when nothing was expected. */
  rate: number | null
}

/**
 * Adherence over a trailing window: expected = anchored occurrences due
 * in [now-windowDays, now] across ACTIVE items; done/missed/skipped from
 * completion rows whose dueAt falls in the window. Occurrences with no
 * completion row count as not-done (they lower the rate) but are not
 * labelled MISSED until recorded as such.
 */
export function computeAdherence(
  items: CareItemLike[],
  completions: CompletionLike[],
  now: Date = new Date(),
  windowDays = 90,
): Adherence {
  const from = new Date(now.getTime() - windowDays * DAY_MS)
  const expected = (items || [])
    .filter((i) => !i.status || i.status === 'ACTIVE')
    .reduce((sum, i) => sum + occurrencesBetween(i, from, now).length, 0)
  let done = 0
  let missed = 0
  let skipped = 0
  for (const c of completions || []) {
    const dueMs = toMs(c.dueAt)
    if (dueMs == null || dueMs < from.getTime() || dueMs > now.getTime()) continue
    if (c.status === 'DONE') done++
    else if (c.status === 'MISSED') missed++
    else if (c.status === 'SKIPPED') skipped++
  }
  const denominator = expected - skipped
  return {
    expected,
    done,
    missed,
    skipped,
    rate: denominator > 0 ? Math.min(1, done / denominator) : null,
  }
}

/** Sort items by next due (overdue first); items with no next due last. */
export function sortByNextDue<T extends CareItemLike>(items: T[]): T[] {
  return [...(items || [])].sort((a, b) => {
    const da = computeItemNextDue(a)?.getTime() ?? Number.MAX_SAFE_INTEGER
    const db = computeItemNextDue(b)?.getTime() ?? Number.MAX_SAFE_INTEGER
    return da - db
  })
}

// ---------- Caregiver consent (db injected) ----------

export const CARE_PLAN_CONSENT_SCOPES = ['CARE_PLAN', 'HEALTH_RECORDS', 'ALL']

export interface CareAccess {
  allowed: boolean
  via: 'OWNER' | 'CONSENT' | null
  consentId?: string
}

/**
 * May `requesterUserId` read `patientId`'s care plan? Owner (the patient's
 * own user id) always; anyone else only with recorded, active consent.
 * Fail closed on any missing row.
 */
export async function checkCarePlanAccess(
  db: any,
  input: { patientId: string; patientUserId: string; requesterUserId: string },
  now: Date = new Date(),
): Promise<CareAccess> {
  if (input.requesterUserId === input.patientUserId) return { allowed: true, via: 'OWNER' }
  const consent = await db.consent.findFirst({
    where: {
      patientId: input.patientId,
      granteeId: input.requesterUserId,
      granteeType: 'FAMILY_MEMBER',
      scope: { in: CARE_PLAN_CONSENT_SCOPES },
      status: 'ACTIVE',
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { id: true },
    orderBy: { grantedAt: 'desc' },
  })
  if (consent) return { allowed: true, via: 'CONSENT', consentId: consent.id }
  return { allowed: false, via: null }
}

/** Parse the JSON conditions column defensively (never throws). */
export function parseConditions(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean).slice(0, 20)
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean).slice(0, 20) : []
  } catch {
    return raw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20)
  }
}

/** API shape: conditions parsed, items sorted by next due with due state,
 *  adherence over the trailing 90 days. Pure given plan+items+completions. */
export function shapeCarePlan(plan: any, now: Date = new Date()) {
  const items = sortByNextDue(plan?.items ?? []).map((item: any) => {
    const due = itemDueState(item, now)
    return {
      ...item,
      nextDueAt: due.nextDueAt,
      overdueDays: due.overdueDays,
      reminderDue: due.reminderDue,
      dueToday: due.dueToday,
    }
  })
  const completions = (plan?.items ?? []).flatMap((i: any) => i.completions ?? [])
  return {
    ...plan,
    conditions: parseConditions(plan?.conditions),
    items,
    adherence: computeAdherence(plan?.items ?? [], completions, now),
  }
}
