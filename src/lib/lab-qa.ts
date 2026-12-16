// Diagnostics QA logic (180-day Partition B) — pure, client-safe,
// unit-tested. Builds on src/lib/lab.ts (order state machine, NABL badge)
// and the licence.ts expiry pattern. Schema additions are proposed in
// ~/workspace/ruralapp-180d-parts/B/schema-proposal.txt; routes persist
// via any-cast delegates until the integrator applies them.
//
// Fail-closed rules:
//  - Result release requires a PASSING QC for that test on that IST day
//    (latest QC wins; a FAIL blocks until a later PASS whose corrective
//    action is recorded). No QC log that day = blocked, not assumed OK.
//  - An amended report supersedes the previous version; the original is
//    retained in version history and never deleted or overwritten.
//  - Expired (previously verified) NABL accreditation removes the badge
//    AND blocks new bookings; a never-claimed accreditation does not
//    block bookings (the licence gate governs trading), and a claimed
//    but unverified one earns no badge.
//  - TAT with missing timestamps is UNKNOWN, never zero/instant.

import { nablBadge, type NablFields } from '@/lib/lab'

// ---------- QC logs + release gate ----------

export const QC_RESULTS = ['PASS', 'FAIL'] as const
export type QcResult = (typeof QC_RESULTS)[number]

export interface QcLogEntry {
  testId: string
  analyserId?: string | null
  result: string
  recordedAt: Date | string
  recordedBy?: string | null
  correctiveAction?: string | null
  qcLevel?: string | null // e.g. L1/L2 control level, free text
}

/** IST calendar-day key (yyyy-mm-dd) — labs operate on Indian days. */
export function istDayKey(at: Date | string): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d)
}

export interface QcGateResult {
  allowed: boolean
  reason: string | null
  /** Latest QC considered for the test/day, if any. */
  latestResult: QcResult | null
  dayKey: string
}

/**
 * May a result for `testId` be released at `releaseAt`?
 * Considers QC logs for the same test and IST day (and same analyser
 * when `analyserId` is given — a log with no analyser recorded counts
 * for any analyser only when the caller does not pin one; when pinned,
 * unlabelled logs do NOT satisfy the gate, fail closed).
 * Latest log of the day decides. A PASS that follows a FAIL unblocks
 * only when corrective action is recorded on the FAIL or the PASS.
 */
export function qcReleaseGate(args: {
  testId: string
  analyserId?: string | null
  qcLogs: QcLogEntry[]
  releaseAt?: Date
  requireDailyQc?: boolean
}): QcGateResult {
  const releaseAt = args.releaseAt ?? new Date()
  const dayKey = istDayKey(releaseAt)
  const requireDailyQc = args.requireDailyQc !== false

  // Future-dated logs never count: a PASS recorded after the release
  // instant (clock skew beyond the instant, backdated release, or a
  // pre-written log) cannot satisfy the gate, and a future FAIL does not
  // block a release that precedes it. The stale window is the IST day:
  // yesterday's PASS never satisfies today's release.
  const sameDay = (args.qcLogs || [])
    .filter((l) => {
      const at = new Date(l.recordedAt).getTime()
      return !Number.isNaN(at) && at <= releaseAt.getTime()
    })
    .filter((l) => l.testId === args.testId && istDayKey(l.recordedAt) === dayKey)
    .filter((l) => !args.analyserId || l.analyserId === args.analyserId)
    .filter((l) => (QC_RESULTS as readonly string[]).includes(l.result))
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())

  if (sameDay.length === 0) {
    return {
      allowed: !requireDailyQc,
      reason: requireDailyQc
        ? 'No QC log for this test today — run and record daily QC before releasing results'
        : null,
      latestResult: null,
      dayKey,
    }
  }

  const latest = sameDay[sameDay.length - 1]
  if (latest.result === 'FAIL') {
    return {
      allowed: false,
      reason: 'Latest QC for this test today FAILED — record corrective action and a passing QC before releasing results',
      latestResult: 'FAIL',
      dayKey,
    }
  }

  // Latest is PASS. If any FAIL preceded it today, corrective action
  // must be on record (on that FAIL or on the recovering PASS).
  const fails = sameDay.filter((l) => l.result === 'FAIL')
  if (fails.length > 0) {
    const documented =
      fails.some((l) => (l.correctiveAction || '').trim()) ||
      !!(latest.correctiveAction || '').trim()
    if (!documented) {
      return {
        allowed: false,
        reason: 'QC failed earlier today and no corrective action is recorded — document it before releasing results',
        latestResult: 'PASS',
        dayKey,
      }
    }
  }
  return { allowed: true, reason: null, latestResult: 'PASS', dayKey }
}

/** Validate a QC log submission; null when valid. */
export function qcLogBlockReason(args: {
  testId?: string | null
  result?: string | null
  correctiveAction?: string | null
  recordedAt?: Date | string | null
  now?: Date
}): string | null {
  if (!(args.testId || '').trim()) return 'testId is required'
  if (!(QC_RESULTS as readonly string[]).includes(args.result || '')) return 'result must be PASS or FAIL'
  if (args.recordedAt != null) {
    const at = new Date(args.recordedAt)
    if (Number.isNaN(at.getTime())) return 'recordedAt is not a valid time'
    // Small device clock-skew allowance; beyond it a QC log may not be
    // pre-written for a future release.
    if (at.getTime() > (args.now ?? new Date()).getTime() + 5 * 60 * 1000) {
      return 'recordedAt is in the future'
    }
  }
  // Corrective action may be recorded later (on the recovering PASS),
  // so a bare FAIL is accepted — the release gate enforces documentation.
  return null
}

// ---------- Sample rejection ----------

export const SAMPLE_REJECTION_REASONS = [
  'HAEMOLYSED',
  'CLOTTED',
  'INSUFFICIENT_VOLUME',
  'MISLABELLED',
  'UNLABELLED',
  'WRONG_CONTAINER',
  'LEAKED_OR_BROKEN',
  'TRANSPORT_DELAY',
  'TEMPERATURE_BREACH',
  'CONTAMINATED',
  'OTHER',
] as const
export type SampleRejectionReason = (typeof SAMPLE_REJECTION_REASONS)[number]

export const SAMPLE_STATES = [
  'AWAITING_COLLECTION',
  'COLLECTED',
  'RECEIVED',
  'REJECTED',
  'RECOLLECTION_REQUESTED',
  'ACCEPTED_FOR_TESTING',
] as const
export type SampleState = (typeof SAMPLE_STATES)[number]

/**
 * A sample can be rejected once it physically exists (COLLECTED /
 * RECEIVED / ACCEPTED_FOR_TESTING — e.g. haemolysis found on the
 * analyser) and before a report is ready. OTHER requires a note so the
 * patient/recollector knows what to fix. Rejection always requests
 * recollection; it never silently cancels the order.
 */
export function sampleRejectionBlockReason(args: {
  orderStatus: string
  sampleState?: string | null
  reason?: string | null
  note?: string | null
}): string | null {
  if (!(SAMPLE_REJECTION_REASONS as readonly string[]).includes(args.reason || '')) {
    return `reason must be one of: ${SAMPLE_REJECTION_REASONS.join(', ')}`
  }
  if (args.reason === 'OTHER' && !(args.note || '').trim()) {
    return 'A note is required when the rejection reason is OTHER'
  }
  if (['REPORT_READY', 'DELIVERED', 'CANCELLED'].includes(args.orderStatus)) {
    return `Sample cannot be rejected when the order is ${args.orderStatus}`
  }
  if (args.orderStatus === 'BOOKED') {
    return 'Sample has not been collected yet — nothing to reject'
  }
  if (args.sampleState === 'REJECTED' || args.sampleState === 'RECOLLECTION_REQUESTED') {
    return 'Sample is already rejected and awaiting recollection'
  }
  return null
}

export function sampleStateAfterRejection(): SampleState {
  return 'RECOLLECTION_REQUESTED'
}

/** Patient-facing recollection message: order code + reason, no result PHI. */
export function sampleRejectionPatientMessage(orderCode: string, reason: string): string {
  const human = reason.replace(/_/g, ' ').toLowerCase()
  return `Your sample for order ${orderCode} could not be tested (${human}). ` +
    'Please book a free recollection — the lab will contact you.'
}

// ---------- Report amendment / versioning ----------

export const REPORT_AMENDMENT_REASONS = [
  'RESULT_CORRECTION',
  'ADDENDUM',
  'CRITICAL_VALUE_UPDATE',
  'PATIENT_DETAIL_CORRECTION',
  'OTHER',
] as const
export type ReportAmendmentReason = (typeof REPORT_AMENDMENT_REASONS)[number]

export interface ReportVersion {
  version: number
  storageKey: string | null
  uploadedAt: Date | string
  uploadedBy?: string | null
  amendmentReason?: string | null
  amendmentNote?: string | null
  supersededAt?: Date | string | null
}

/**
 * Amendment rules: only once a report exists (REPORT_READY/DELIVERED —
 * unlike the plain re-upload in lab.ts, amendment is allowed AFTER
 * delivery because correcting a delivered result is exactly when it
 * matters most), reason required, OTHER requires a note.
 */
export function reportAmendmentBlockReason(args: {
  orderStatus: string
  hasReport: boolean
  reason?: string | null
  note?: string | null
}): string | null {
  if (!args.hasReport) return 'No report exists yet — upload the first report instead of amending'
  if (args.orderStatus !== 'REPORT_READY' && args.orderStatus !== 'DELIVERED') {
    return `Report cannot be amended while the order is ${args.orderStatus}`
  }
  if (!(REPORT_AMENDMENT_REASONS as readonly string[]).includes(args.reason || '')) {
    return `reason must be one of: ${REPORT_AMENDMENT_REASONS.join(', ')}`
  }
  if (args.reason === 'OTHER' && !(args.note || '').trim()) {
    return 'A note is required when the amendment reason is OTHER'
  }
  return null
}

export function nextReportVersion(existing: ReportVersion[]): number {
  return (existing || []).reduce((max, v) => Math.max(max, v.version || 0), 0) + 1
}

/** The current (non-superseded, highest) version, or null. */
export function currentReportVersion(existing: ReportVersion[]): ReportVersion | null {
  const live = (existing || []).filter((v) => !v.supersededAt)
  if (!live.length) return null
  return live.reduce((a, b) => (b.version > a.version ? b : a))
}

/**
 * Version history for the wire: storage keys never leave the server;
 * clients download the current version via the ownership-checked report
 * endpoint. Superseded versions stay listed (auditability) with their
 * reason, but are not downloadable by patients.
 */
export function reportVersionHistoryDto(existing: ReportVersion[], viewer: 'patient' | 'lab' | 'admin') {
  const current = currentReportVersion(existing)
  return [...(existing || [])]
    .sort((a, b) => a.version - b.version)
    .map((v) => ({
      version: v.version,
      isCurrent: !!current && v.version === current.version,
      uploadedAt: new Date(v.uploadedAt).toISOString(),
      amendmentReason: v.amendmentReason ?? null,
      amendmentNote: viewer === 'patient' ? null : (v.amendmentNote ?? null),
      supersededAt: v.supersededAt ? new Date(v.supersededAt).toISOString() : null,
    }))
}

/** Patient notification payload for an amendment — order code only, no PHI. */
export function reportAmendmentNotification(orderCode: string, version: number) {
  return {
    type: 'LAB_REPORT_AMENDED',
    title: 'Lab Report Updated',
    message: `Your lab report for order ${orderCode} has been updated (version ${version}). ` +
      'Open the app to download the latest version. The earlier version is retained by the lab.',
    data: { orderCode, version },
  }
}

// ---------- Turnaround time (TAT) ----------

export interface TatTimestamps {
  collectedAt?: Date | string | null
  receivedAt?: Date | string | null
  reportedAt?: Date | string | null
  deliveredAt?: Date | string | null
}

export interface TatResult {
  /** collected -> reported, minutes; null when either end is missing. */
  totalMinutes: number | null
  transportMinutes: number | null // collected -> received
  labMinutes: number | null // received -> reported
  targetMinutes: number
  /** Completed TAT exceeded target, or in-progress age already exceeds it. */
  breached: boolean
  inProgress: boolean
  /** Age since collection when still unreported; null otherwise. */
  ageMinutes: number | null
}

function minutesBetween(a?: Date | string | null, b?: Date | string | null): number | null {
  if (!a || !b) return null
  const start = new Date(a).getTime()
  const end = new Date(b).getTime()
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null
  return Math.round((end - start) / 60000)
}

export const DEFAULT_TAT_TARGET_HOURS = 24

export function computeTat(
  ts: TatTimestamps,
  opts: { targetHours?: number; now?: Date } = {},
): TatResult {
  const targetMinutes = Math.round((opts.targetHours ?? DEFAULT_TAT_TARGET_HOURS) * 60)
  const totalMinutes = minutesBetween(ts.collectedAt, ts.reportedAt)
  const inProgress = !!ts.collectedAt && !ts.reportedAt
  const ageMinutes = inProgress
    ? minutesBetween(ts.collectedAt, opts.now ?? new Date())
    : null
  return {
    totalMinutes,
    transportMinutes: minutesBetween(ts.collectedAt, ts.receivedAt),
    labMinutes: minutesBetween(ts.receivedAt, ts.reportedAt),
    targetMinutes,
    breached:
      (totalMinutes != null && totalMinutes > targetMinutes) ||
      (ageMinutes != null && ageMinutes > targetMinutes),
    inProgress,
    ageMinutes,
  }
}

export interface TatStats {
  sampleSize: number // orders with a computable total TAT
  medianMinutes: number | null
  p90Minutes: number | null
  withinTargetPct: number | null
  breachedCount: number // completed breaches
  inProgressBreachedCount: number
  unknownCount: number // collected but missing timestamps to judge
}

export function tatStats(
  orders: TatTimestamps[],
  opts: { targetHours?: number; now?: Date } = {},
): TatStats {
  const results = (orders || []).map((o) => computeTat(o, opts))
  const totals = results
    .map((r) => r.totalMinutes)
    .filter((m): m is number => m != null)
    .sort((a, b) => a - b)
  const percentile = (p: number): number | null => {
    if (!totals.length) return null
    const idx = Math.min(totals.length - 1, Math.ceil((p / 100) * totals.length) - 1)
    return totals[Math.max(0, idx)]
  }
  const within = totals.filter((m) => m <= Math.round((opts.targetHours ?? DEFAULT_TAT_TARGET_HOURS) * 60)).length
  return {
    sampleSize: totals.length,
    medianMinutes: percentile(50),
    p90Minutes: percentile(90),
    withinTargetPct: totals.length ? Math.round((within / totals.length) * 1000) / 10 : null,
    breachedCount: results.filter((r) => !r.inProgress && r.breached).length,
    inProgressBreachedCount: results.filter((r) => r.inProgress && r.breached).length,
    unknownCount: results.filter((r) => r.totalMinutes == null && !r.inProgress).length,
  }
}

// ---------- NABL accreditation expiry enforcement ----------

export type AccreditationState =
  | 'NOT_CLAIMED'
  | 'PENDING_VERIFICATION'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED'

export const NABL_EXPIRY_WARNING_DAYS = 30

export function accreditationState(
  fields: NablFields | null | undefined,
  now: Date = new Date(),
  warningDays: number = NABL_EXPIRY_WARNING_DAYS,
): { state: AccreditationState; badgeVerified: boolean; validUntil: string | null } {
  const badge = nablBadge(fields, now)
  const number = (fields?.nablNumber || fields?.accreditationNumber || '').trim()
  const verifiedRaw = fields?.nablVerifiedAt ?? fields?.accreditationVerifiedAt ?? null
  const validRaw = fields?.nablValidUntil ?? fields?.accreditationValidUntil ?? null
  const validUntil = validRaw ? new Date(validRaw) : null
  const validUntilOk = !!validUntil && !Number.isNaN(validUntil.getTime())

  if (!number && !verifiedRaw) return { state: 'NOT_CLAIMED', badgeVerified: false, validUntil: null }
  if (!verifiedRaw || !validUntilOk) {
    return { state: 'PENDING_VERIFICATION', badgeVerified: false, validUntil: null }
  }
  if ((validUntil as Date).getTime() <= now.getTime()) {
    // Badge already removed by nablBadge(); state drives booking block.
    return { state: 'EXPIRED', badgeVerified: false, validUntil: (validUntil as Date).toISOString() }
  }
  const soon = (validUntil as Date).getTime() - now.getTime() <= warningDays * 86400_000
  return {
    state: soon ? 'EXPIRING_SOON' : 'ACTIVE',
    badgeVerified: badge.verified,
    validUntil: (validUntil as Date).toISOString(),
  }
}

/**
 * New-booking block for accreditation (licence gate is separate and
 * always applies). Only a previously-verified, now-expired accreditation
 * blocks: the lab traded on that claim, so bookings pause until renewal
 * is admin-verified. In-flight orders are never blocked by this — report
 * delivery must not strand a patient (same principle as lab.ts licence
 * transitions).
 */
export function accreditationBookingBlockReason(
  fields: NablFields | null | undefined,
  now: Date = new Date(),
): string | null {
  const { state } = accreditationState(fields, now)
  if (state === 'EXPIRED') {
    return 'Lab NABL accreditation has expired — new bookings are paused until renewal is verified'
  }
  return null
}
