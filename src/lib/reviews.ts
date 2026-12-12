// Verified reviews: eligibility, bayesian aggregation, abuse flags
// (90-day, partition C). Pure and unit-tested; routes load the facts.
//
// Eligibility contract — a review is "verified" only when it is tied
// to a completed transaction that belongs to the reviewer and whose
// counterparty is exactly the review target:
//   PHARMACY  delivered order, order.pharmacyId === targetId
//   DELIVERY  delivered order, delivery.partnerId === targetId
//   DOCTOR    completed appointment, appointment.doctorId === targetId
//   LAB       delivered/report-ready lab order, labOrder.labId === targetId
// One review per (user, transaction, target) — enforced in the route
// and by the @@unique in the schema additions doc.
//
// Aggregation: bayesian average with a prior (default mean 3.8,
// weight 10 reviews) so one 5-star review cannot outrank a pharmacy
// with 200 reviews averaging 4.6. rankingScore is the same number —
// listing sorts use it; the raw average stays available for display.
//
// Abuse flags (never auto-delete; flagged reviews go to the admin
// moderation queue as PENDING_REVIEW and are excluded from public
// lists + aggregation until approved):
//   VELOCITY        >5 reviews by the user in 24h
//   DUPLICATE_TEXT  same normalized text as a recent review (by anyone
//                   on the same target, or by this user anywhere)
//   RATING_BURST    >=5 reviews on the target in 1h, all same extreme
//                   rating (all 5 or all 1) — astroturf / brigading shape

export const REVIEW_TARGET_TYPES = ['PHARMACY', 'DOCTOR', 'DELIVERY', 'LAB'] as const
export type ReviewTargetType = (typeof REVIEW_TARGET_TYPES)[number]

export const MODERATION_STATUSES = ['APPROVED', 'PENDING_REVIEW', 'HIDDEN', 'REJECTED'] as const
export type ModerationStatus = (typeof MODERATION_STATUSES)[number]

export interface ReviewEligibilityFacts {
  targetType: string
  targetId: string
  /** Patient row id of the reviewer (session), null if not a patient. */
  patientId: string | null
  order?: {
    patientId: string
    pharmacyId: string
    status: string
    deliveryPartnerId?: string | null
  } | null
  appointment?: { patientId: string; doctorId: string; status: string } | null
  labOrder?: { patientId: string; labId: string; status: string } | null
}

export interface EligibilityResult {
  ok: boolean
  code?: string
  message?: string
}

const fail = (code: string, message: string): EligibilityResult => ({ ok: false, code, message })

export function checkReviewEligibility(f: ReviewEligibilityFacts): EligibilityResult {
  if (!(REVIEW_TARGET_TYPES as readonly string[]).includes(f.targetType)) {
    return fail('INVALID_TARGET_TYPE', 'Invalid targetType')
  }
  if (!f.targetId) return fail('TARGET_REQUIRED', 'targetId required')
  if (!f.patientId) {
    return fail('NOT_A_PATIENT', 'Only patients with a completed order/appointment can review')
  }
  switch (f.targetType) {
    case 'PHARMACY':
    case 'DELIVERY': {
      if (!f.order) return fail('ORDER_REQUIRED', 'orderId of a delivered order is required')
      if (f.order.patientId !== f.patientId) return fail('ORDER_NOT_OWNED', 'Order does not belong to you')
      if (f.order.status !== 'DELIVERED') {
        return fail('ORDER_NOT_DELIVERED', 'You can review only after the order is delivered')
      }
      if (f.targetType === 'PHARMACY' && f.order.pharmacyId !== f.targetId) {
        return fail('TARGET_MISMATCH', 'That pharmacy did not fulfil this order')
      }
      if (f.targetType === 'DELIVERY') {
        if (!f.order.deliveryPartnerId) return fail('NO_DELIVERY_PARTNER', 'This order had no delivery partner')
        if (f.order.deliveryPartnerId !== f.targetId) {
          return fail('TARGET_MISMATCH', 'That partner did not deliver this order')
        }
      }
      return { ok: true }
    }
    case 'DOCTOR': {
      if (!f.appointment) return fail('APPOINTMENT_REQUIRED', 'appointmentId of a completed appointment is required')
      if (f.appointment.patientId !== f.patientId) return fail('APPOINTMENT_NOT_OWNED', 'Appointment does not belong to you')
      if (f.appointment.status !== 'COMPLETED') {
        return fail('APPOINTMENT_NOT_COMPLETED', 'You can review only after the appointment is completed')
      }
      if (f.appointment.doctorId !== f.targetId) return fail('TARGET_MISMATCH', 'That doctor did not take this appointment')
      return { ok: true }
    }
    case 'LAB': {
      if (!f.labOrder) return fail('LAB_ORDER_REQUIRED', 'labOrderId of a completed lab order is required')
      if (f.labOrder.patientId !== f.patientId) return fail('LAB_ORDER_NOT_OWNED', 'Lab order does not belong to you')
      if (!['DELIVERED', 'REPORT_READY'].includes(f.labOrder.status)) {
        return fail('LAB_ORDER_NOT_COMPLETED', 'You can review only after the lab order is completed')
      }
      if (f.labOrder.labId !== f.targetId) return fail('TARGET_MISMATCH', 'That lab did not process this order')
      return { ok: true }
    }
    default:
      return fail('INVALID_TARGET_TYPE', 'Invalid targetType')
  }
}

// ---------- Aggregation ----------

export const REVIEW_PRIOR_MEAN = 3.8
export const REVIEW_PRIOR_WEIGHT = 10

export function reviewPriorFromEnv(): { mean: number; weight: number } {
  const mean = Number(process.env.REVIEW_PRIOR_MEAN)
  const weight = Number(process.env.REVIEW_PRIOR_WEIGHT)
  return {
    mean: Number.isFinite(mean) && mean >= 1 && mean <= 5 ? mean : REVIEW_PRIOR_MEAN,
    weight: Number.isFinite(weight) && weight >= 0 ? weight : REVIEW_PRIOR_WEIGHT,
  }
}

/**
 * Bayesian average: (priorMean*priorWeight + sum) / (priorWeight + count).
 * 0 reviews -> priorMean (neutral, not 0: an unrated pharmacy must not
 * sort below a 1-star one). Rounded to 2 decimals for storage/display.
 */
export function bayesianAverage(
  ratingSum: number,
  ratingCount: number,
  prior: { mean: number; weight: number } = { mean: REVIEW_PRIOR_MEAN, weight: REVIEW_PRIOR_WEIGHT },
): number {
  const count = Math.max(0, Math.trunc(ratingCount || 0))
  const sum = Number.isFinite(ratingSum) ? ratingSum : 0
  const value = (prior.mean * prior.weight + sum) / (prior.weight + count)
  return Math.round(value * 100) / 100
}

export function rawAverage(ratingSum: number, ratingCount: number): number | null {
  if (!ratingCount || ratingCount <= 0) return null
  return Math.round((ratingSum / ratingCount) * 10) / 10
}

/** Sort key for pharmacy/doctor listings. Higher is better. */
export function rankingScore(
  ratingSum: number,
  ratingCount: number,
  prior?: { mean: number; weight: number },
): number {
  return bayesianAverage(ratingSum, ratingCount, prior)
}

// ---------- Abuse flags ----------

export type AbuseFlag = 'VELOCITY' | 'DUPLICATE_TEXT' | 'RATING_BURST'

export interface RecentReview {
  userId: string
  targetType: string
  targetId: string
  rating: number
  title?: string | null
  comment?: string | null
  createdAt: Date | string
}

export function normalizeReviewText(title?: string | null, comment?: string | null): string {
  return `${title || ''} ${comment || ''}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const ABUSE_LIMITS = {
  velocityPer24h: 5,
  burstWindowMinutes: 60,
  burstCount: 5,
} as const

/**
 * Flag a candidate review against recent history. `recent` should
 * contain the user's reviews from the last 24h plus the target's
 * reviews from the last hour (route loads both; overlap is fine).
 */
export function detectAbuseFlags(
  candidate: {
    userId: string
    targetType: string
    targetId: string
    rating: number
    title?: string | null
    comment?: string | null
  },
  recent: RecentReview[],
  now: Date = new Date(),
): AbuseFlag[] {
  const flags: AbuseFlag[] = []
  const nowMs = now.getTime()
  const rows = (recent || []).map((r) => ({ ...r, t: new Date(r.createdAt).getTime() }))

  const mine24h = rows.filter((r) => r.userId === candidate.userId && nowMs - r.t <= 24 * 60 * 60 * 1000)
  if (mine24h.length >= ABUSE_LIMITS.velocityPer24h) flags.push('VELOCITY')

  const text = normalizeReviewText(candidate.title, candidate.comment)
  if (text.length >= 12) {
    const duplicate = rows.some((r) => {
      if (normalizeReviewText(r.title, r.comment) !== text) return false
      // Same user reposting anywhere, or anyone posting identical text
      // on the same target, is the copy-paste shape we queue for review.
      return r.userId === candidate.userId ||
        (r.targetType === candidate.targetType && r.targetId === candidate.targetId)
    })
    if (duplicate) flags.push('DUPLICATE_TEXT')
  }

  if (candidate.rating === 5 || candidate.rating === 1) {
    const burstWindowMs = ABUSE_LIMITS.burstWindowMinutes * 60 * 1000
    const sameExtreme = rows.filter(
      (r) =>
        r.targetType === candidate.targetType &&
        r.targetId === candidate.targetId &&
        r.rating === candidate.rating &&
        nowMs - r.t <= burstWindowMs,
    )
    // Candidate itself makes burstCount within the window.
    if (sameExtreme.length + 1 >= ABUSE_LIMITS.burstCount) flags.push('RATING_BURST')
  }

  return flags
}

/** Flagged reviews wait for a human; clean verified reviews publish. */
export function initialModerationStatus(flags: AbuseFlag[]): ModerationStatus {
  return flags.length > 0 ? 'PENDING_REVIEW' : 'APPROVED'
}

/** Only APPROVED + not hidden reviews are public and count in ratings. */
export function isPublicReview(review: { hidden?: boolean | null; moderationStatus?: string | null }): boolean {
  if (review.hidden) return false
  // Rows predating the moderationStatus column read as undefined here;
  // the route treats missing column as APPROVED for legacy rows only.
  return !review.moderationStatus || review.moderationStatus === 'APPROVED'
}
