// Lab order domain logic (90-day Partition E) — pure, client-safe, unit-tested.
//
// State machine:
//   BOOKED -> SAMPLE_COLLECTED -> PROCESSING -> REPORT_READY -> DELIVERED
//   BOOKED | SAMPLE_COLLECTED -> CANCELLED (lab/admin; patient: BOOKED only)
// REPORT_READY is entered only by uploading a report to private storage
// (POST /lab-orders/[id]/report) or via the status route when a report is
// already stored. DELIVERED/CANCELLED are terminal. No skipping, no going
// back, no cancelling once processing has started (sample is in the lab;
// the patient must receive the result or an admin resolves it out of band).
//
// Report storage reference: LabOrder.reportUrl (legacy column name) holds
// ONLY a private reference `private://lab-reports/<object-key>` — never a
// public/signed URL. Reads mint a short-lived signed URL after an
// ownership check (GET /lab-orders/[id]/report). Legacy http(s) values are
// treated as unsafe and are never served (fail closed; re-upload required).
// Schema follow-up (reportStorageKey etc.) is listed in
// ~/workspace/ruralapp-90d-parts/E-lab.md — the reference format survives
// that migration unchanged (copy the key part into the new column).

export const LAB_ORDER_STATUSES = [
  'BOOKED',
  'SAMPLE_COLLECTED',
  'PROCESSING',
  'REPORT_READY',
  'DELIVERED',
  'CANCELLED',
] as const

export type LabOrderStatus = (typeof LAB_ORDER_STATUSES)[number]

export function isLabOrderStatus(value: unknown): value is LabOrderStatus {
  return typeof value === 'string' && (LAB_ORDER_STATUSES as readonly string[]).includes(value)
}

/** Roles that operate a lab. LAB_ADMIN is what register-lab issues;
 *  LAB_OPERATOR is the legacy name some routes used — accept both. */
export const LAB_STAFF_ROLES = ['LAB_ADMIN', 'LAB_OPERATOR'] as const
export const LAB_ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'] as const

export function isLabStaffRole(role: string | null | undefined): boolean {
  return !!role && (LAB_STAFF_ROLES as readonly string[]).includes(role)
}

export function isAdminRole(role: string | null | undefined): boolean {
  return !!role && (LAB_ADMIN_ROLES as readonly string[]).includes(role)
}

const TRANSITIONS: Record<LabOrderStatus, readonly LabOrderStatus[]> = {
  BOOKED: ['SAMPLE_COLLECTED', 'CANCELLED'],
  SAMPLE_COLLECTED: ['PROCESSING', 'CANCELLED'],
  PROCESSING: ['REPORT_READY'],
  REPORT_READY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
}

export function allowedNextStatuses(from: string): LabOrderStatus[] {
  return isLabOrderStatus(from) ? [...TRANSITIONS[from]] : []
}

export function isTerminalLabStatus(status: string): boolean {
  return status === 'DELIVERED' || status === 'CANCELLED'
}

export type LabActor = 'patient' | 'lab' | 'admin'

export function labActorForRole(role: string | null | undefined): LabActor | null {
  if (role === 'PATIENT') return 'patient'
  if (isLabStaffRole(role)) return 'lab'
  if (isAdminRole(role)) return 'admin'
  return null
}

/**
 * Null when the transition is allowed; otherwise a client-safe reason.
 * `hasReport` = a private report object is stored for this order.
 */
export function labTransitionBlockReason(args: {
  from: string
  to: string
  actor: LabActor
  hasReport: boolean
}): string | null {
  const { from, to, actor, hasReport } = args
  if (!isLabOrderStatus(from)) return `Unknown current status: ${from}`
  if (!isLabOrderStatus(to)) return `Unknown status: ${to}`
  if (from === to) return `Order is already ${to}`
  if (!TRANSITIONS[from].includes(to)) {
    return isTerminalLabStatus(from)
      ? `Order is ${from} and cannot change`
      : `Cannot transition from ${from} to ${to}`
  }
  if (actor === 'patient' && !(from === 'BOOKED' && to === 'CANCELLED')) {
    return 'Patients can only cancel a booked lab order before sample collection'
  }
  if ((to === 'REPORT_READY' || to === 'DELIVERED') && !hasReport) {
    return 'Upload the report file first — a report cannot be marked ready or delivered without one'
  }
  return null
}

/** Transitions that advance physical work and therefore require the lab's
 *  licence to be verified and unexpired. Report upload / delivery / cancel
 *  stay allowed so an expiring licence never strands a patient result. */
export function labTransitionNeedsValidLicence(to: string): boolean {
  return to === 'SAMPLE_COLLECTED' || to === 'PROCESSING'
}

// ---------- Report storage reference ----------

export const LAB_REPORT_BUCKET = 'lab-reports'
const REPORT_REF_PREFIX = `private://${LAB_REPORT_BUCKET}/`

export function makeReportRef(objectKey: string): string {
  return REPORT_REF_PREFIX + objectKey.replace(/^\/+/, '')
}

export type ReportRef =
  | { kind: 'private'; bucket: string; key: string }
  | { kind: 'legacy-external' }
  | { kind: 'none' }

/** Parse the stored LabOrder.reportUrl value. Anything that is not our
 *  private reference (including legacy public http(s) URLs and data: URLs)
 *  is legacy-external and must never be served to anyone. */
export function parseReportRef(stored: string | null | undefined): ReportRef {
  const value = (stored || '').trim()
  if (!value) return { kind: 'none' }
  if (value.startsWith(REPORT_REF_PREFIX)) {
    const key = value.slice(REPORT_REF_PREFIX.length)
    if (key && !key.includes('..') && !key.startsWith('/')) {
      return { kind: 'private', bucket: LAB_REPORT_BUCKET, key }
    }
    return { kind: 'legacy-external' }
  }
  return { kind: 'legacy-external' }
}

export function hasPrivateReport(stored: string | null | undefined): boolean {
  return parseReportRef(stored).kind === 'private'
}

/** Object key for a report upload. `randomPart` is injected (crypto in the
 *  route) so this stays pure/testable. No patient/test names in the key. */
export function labReportObjectKey(orderId: string, ext: string, randomPart: string): string {
  const safeOrder = orderId.replace(/[^A-Za-z0-9_-]/g, '')
  const safeExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '') || 'pdf'
  const safeRand = randomPart.replace(/[^A-Za-z0-9_-]/g, '')
  return `lab-orders/${safeOrder}/${safeRand}.${safeExt}`
}

export const LAB_REPORT_MAX_BYTES = 10 * 1024 * 1024
export const LAB_REPORT_CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/** Sniff the real file type from magic bytes; null when unsupported.
 *  Extension/MIME from the client are never trusted for PHI uploads. */
export function sniffReportFileType(bytes: Uint8Array): { ext: string; contentType: string } | null {
  const startsWith = (sig: number[], offset = 0) =>
    sig.every((b, i) => bytes[offset + i] === b)
  if (startsWith([0x25, 0x50, 0x44, 0x46])) return { ext: 'pdf', contentType: 'application/pdf' } // %PDF
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { ext: 'png', contentType: 'image/png' }
  if (startsWith([0xff, 0xd8, 0xff])) return { ext: 'jpg', contentType: 'image/jpeg' }
  // RIFF....WEBP
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8))
    return { ext: 'webp', contentType: 'image/webp' }
  return null
}

/** Report upload is allowed while processing, and as a correction/re-upload
 *  once ready. Never before the sample exists, never after delivery. */
export function labReportUploadBlockReason(status: string): string | null {
  if (status === 'PROCESSING' || status === 'REPORT_READY') return null
  if (status === 'DELIVERED') return 'Report already delivered; contact admin to correct it'
  if (status === 'CANCELLED') return 'Order is cancelled'
  return 'Collect the sample and start processing before uploading the report'
}

// ---------- Report access ----------

export interface LabReportViewer {
  role: string | null | undefined
  /** Viewer's patient profile id (PATIENT role). */
  patientId?: string | null
  /** Viewer's lab id (lab staff roles), resolved server-side. */
  labId?: string | null
}

export interface LabReportOrder {
  patientId: string
  labId: string
  status: string
  reportUrl?: string | null
}

export type LabReportAccess =
  | { allowed: true; via: 'patient' | 'lab' | 'admin' }
  | { allowed: false; reason: 'no-report' | 'legacy-report' | 'not-ready' | 'not-owner' | 'forbidden-role' }

/**
 * Who may download a lab report:
 *  - the patient who booked it, once REPORT_READY/DELIVERED;
 *  - staff of the lab that produced it (any status with a stored report,
 *    so they can verify a re-upload);
 *  - platform admins.
 * Everyone else (other patients, other labs, doctors without a consent
 * flow, anonymous) is denied. Legacy external report URLs are denied to
 * all — they may be public links to PHI and must be re-uploaded privately.
 */
export function labReportAccess(viewer: LabReportViewer, order: LabReportOrder): LabReportAccess {
  const ref = parseReportRef(order.reportUrl)
  if (ref.kind === 'none') return { allowed: false, reason: 'no-report' }
  if (ref.kind === 'legacy-external') return { allowed: false, reason: 'legacy-report' }

  if (isAdminRole(viewer.role)) return { allowed: true, via: 'admin' }
  if (isLabStaffRole(viewer.role)) {
    return viewer.labId && viewer.labId === order.labId
      ? { allowed: true, via: 'lab' }
      : { allowed: false, reason: 'not-owner' }
  }
  if (viewer.role === 'PATIENT') {
    if (!viewer.patientId || viewer.patientId !== order.patientId) {
      return { allowed: false, reason: 'not-owner' }
    }
    if (order.status !== 'REPORT_READY' && order.status !== 'DELIVERED') {
      return { allowed: false, reason: 'not-ready' }
    }
    return { allowed: true, via: 'patient' }
  }
  return { allowed: false, reason: 'forbidden-role' }
}

// ---------- NABL / accreditation ----------
//
// Columns do not exist yet (schema is coordinator-owned; exact additions in
// E-lab.md). This logic is written against the planned field names and is
// defensive: missing fields => no badge, ever. The badge shows ONLY when an
// admin has verified the accreditation AND it is unexpired — a lab typing a
// number into a form is never enough.

export interface NablFields {
  nablNumber?: string | null
  nablValidUntil?: Date | string | null
  nablVerifiedAt?: Date | string | null
  /** Planned generic names, accepted as aliases. */
  accreditationNumber?: string | null
  accreditationValidUntil?: Date | string | null
  accreditationVerifiedAt?: Date | string | null
}

export interface NablBadge {
  /** True only when verified + unexpired; UI must gate the badge on this. */
  verified: boolean
  number: string | null
  validUntil: string | null
}

export function nablBadge(fields: NablFields | null | undefined, now: Date = new Date()): NablBadge {
  const number = (fields?.nablNumber || fields?.accreditationNumber || '').trim() || null
  const validRaw = fields?.nablValidUntil ?? fields?.accreditationValidUntil ?? null
  const verifiedRaw = fields?.nablVerifiedAt ?? fields?.accreditationVerifiedAt ?? null
  const validUntil = validRaw ? new Date(validRaw) : null
  const validUntilOk = !!validUntil && !Number.isNaN(validUntil.getTime())
  const verified =
    !!number &&
    !!verifiedRaw &&
    validUntilOk &&
    (validUntil as Date).getTime() > now.getTime()
  return {
    verified,
    // Never expose an unverified/expired accreditation number as a claim.
    number: verified ? number : null,
    validUntil: verified && validUntil ? validUntil.toISOString() : null,
  }
}

/** Validate a submitted NABL number/validity pair (register + admin verify).
 *  Both-or-neither; validity must be a future date. Null = valid/absent. */
export function nablSubmissionBlockReason(args: {
  nablNumber?: string | null
  nablValidUntil?: string | number | Date | null
  now?: Date
}): string | null {
  const number = (args.nablNumber || '').toString().trim()
  const hasValidity = args.nablValidUntil != null && args.nablValidUntil !== ''
  if (!number && !hasValidity) return null
  if (!number) return 'nablNumber is required when nablValidUntil is given'
  if (!hasValidity) return 'nablValidUntil is required when nablNumber is given'
  const validUntil = new Date(args.nablValidUntil as string)
  if (Number.isNaN(validUntil.getTime())) return 'nablValidUntil must be a valid date'
  if (validUntil.getTime() <= (args.now ?? new Date()).getTime()) {
    return 'NABL validity date is in the past'
  }
  return null
}
