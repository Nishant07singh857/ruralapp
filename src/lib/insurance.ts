// Insurance / cashless integration (180-day world-class phase, partition A).
//
// HONESTY RULES (fail closed, never fake):
// - No insurer/TPA partnership exists yet. Without INSURANCE_TPA_PROVIDER /
//   INSURANCE_TPA_BASE_URL / INSURANCE_TPA_API_KEY in env, eligibility,
//   pre-auth submission and claim submission throw
//   InsuranceNotConfiguredError (routes map to 503) and records stay in
//   DRAFT. Nothing here fabricates eligibility or an approval.
// - APPROVED / PARTIALLY_APPROVED / REJECTED may only be recorded from
//   (a) an authenticated TPA callback (INSURANCE_CALLBACK_SECRET), or
//   (b) an admin recording an offline TPA decision WITH the insurer
//   reference number (manual cashless desk), audit-logged as MANUAL.
//   Patients can never set a decision status.
// - Provider HTTP contract below is OUR adapter contract for a future TPA
//   integration (POST {BASE}/eligibility | /pre-auths | /claims, Bearer
//   API key, JSON). A real TPA will need a mapping layer; responses are
//   parsed strictly and any malformed/non-2xx response is an error, never
//   a default "eligible/approved".
// - Money is integer paise (BigInt columns), same as the rest of the app.
//
// DB-free pure logic + injectable fetch (unit-tests without Prisma).
// Models coded against: InsurancePolicy, InsurancePreAuth, InsuranceClaim,
// InsuranceDocument, InsuranceStatusHistory
// (see ~/workspace/ruralapp-180d-parts/A/schema-proposal.txt).

export { verifyCallbackSecret } from './abdm'

// ---------------------------------------------------------------------------
// Configuration (env-gated, fail closed)
// ---------------------------------------------------------------------------

export interface InsuranceConfig {
  configured: boolean
  /** Names of missing env vars (never values). */
  missing: string[]
  provider: string | null
  baseUrl: string | null
  callbackConfigured: boolean
  /** Private storage bucket for claim documents. */
  documentsBucket: string
}

export function getInsuranceConfig(env: Record<string, string | undefined> = process.env): InsuranceConfig {
  const required: Record<string, string | undefined> = {
    INSURANCE_TPA_PROVIDER: env.INSURANCE_TPA_PROVIDER,
    INSURANCE_TPA_BASE_URL: env.INSURANCE_TPA_BASE_URL,
    INSURANCE_TPA_API_KEY: env.INSURANCE_TPA_API_KEY,
  }
  const missing = Object.entries(required)
    .filter(([, v]) => !v || !String(v).trim())
    .map(([k]) => k)
  return {
    configured: missing.length === 0,
    missing,
    provider: env.INSURANCE_TPA_PROVIDER || null,
    baseUrl: env.INSURANCE_TPA_BASE_URL?.replace(/\/+$/, '') || null,
    callbackConfigured: Boolean(env.INSURANCE_CALLBACK_SECRET?.trim()),
    documentsBucket: env.INSURANCE_DOCS_BUCKET?.trim() || 'insurance-docs',
  }
}

export class InsuranceNotConfiguredError extends Error {
  readonly code = 'INSURANCE_NOT_CONFIGURED'
  readonly status = 503
  readonly missing: string[]
  constructor(missing: string[]) {
    super(`Insurance/TPA integration is not configured (missing: ${missing.join(', ') || 'unknown'}). ` +
      'No eligibility check or submission was performed.')
    this.name = 'InsuranceNotConfiguredError'
    this.missing = missing
  }
}

export class InsuranceProviderError extends Error {
  readonly code = 'INSURANCE_PROVIDER_ERROR'
  readonly status = 502
  readonly providerStatus: number
  constructor(providerStatus: number, message: string) {
    super(message)
    this.name = 'InsuranceProviderError'
    this.providerStatus = providerStatus
  }
}

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

export const POLICY_TYPES = ['INDIVIDUAL', 'FAMILY_FLOATER', 'GROUP', 'GOVT_SCHEME'] as const
export type PolicyType = (typeof POLICY_TYPES)[number]

export const POLICY_STATUSES = ['ACTIVE', 'EXPIRED', 'CANCELLED'] as const
export const POLICY_VERIFICATION_STATUSES = ['UNVERIFIED', 'VERIFIED', 'FAILED'] as const
export const ELIGIBILITY_STATUSES = ['UNKNOWN', 'ELIGIBLE', 'NOT_ELIGIBLE'] as const

export interface PolicyLike {
  status: string
  validFrom?: Date | string | null
  validTo?: Date | string | null
  verificationStatus?: string | null
  eligibilityStatus?: string | null
  sumInsuredPaise?: bigint | number | null
}

/** Stored status as of `now`: an ACTIVE policy past validTo reads EXPIRED. */
export function effectivePolicyStatus(policy: PolicyLike, now: Date = new Date()): string {
  if (policy.status === 'ACTIVE' && policy.validTo &&
      new Date(policy.validTo).getTime() < now.getTime()) {
    return 'EXPIRED'
  }
  return policy.status
}

export function isPolicyInForce(policy: PolicyLike, now: Date = new Date()): boolean {
  if (effectivePolicyStatus(policy, now) !== 'ACTIVE') return false
  if (policy.validFrom && new Date(policy.validFrom).getTime() > now.getTime()) return false
  return true
}

/** Policy numbers are sensitive: only last 4 ever displayed. */
export function maskPolicyNumber(last4OrFull: string | null | undefined): string {
  const tail = String(last4OrFull ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(-4)
  return `••••${tail.padStart(4, '•')}`
}

export function policyLast4(policyNumber: string): string {
  return String(policyNumber).replace(/[^a-zA-Z0-9]/g, '').slice(-4)
}

// ---------------------------------------------------------------------------
// Pre-auth state machine
//   DRAFT -> SUBMITTED -> QUERIED -> SUBMITTED (resubmit after query)
//   SUBMITTED/QUERIED -> APPROVED | PARTIALLY_APPROVED | REJECTED
//   DRAFT/SUBMITTED/QUERIED -> CANCELLED (patient/admin withdraw)
//   APPROVED/PARTIALLY_APPROVED/REJECTED/CANCELLED are terminal for the
//   pre-auth itself (a claim may still follow an approval).
// ---------------------------------------------------------------------------

export const PREAUTH_STATUSES = [
  'DRAFT', 'SUBMITTED', 'QUERIED', 'APPROVED', 'PARTIALLY_APPROVED',
  'REJECTED', 'CANCELLED',
] as const
export type PreAuthStatus = (typeof PREAUTH_STATUSES)[number]

export const PREAUTH_TRANSITIONS: Record<PreAuthStatus, PreAuthStatus[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['QUERIED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED'],
  QUERIED: ['SUBMITTED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: [],
  PARTIALLY_APPROVED: [],
  REJECTED: [],
  CANCELLED: [],
}

// ---------------------------------------------------------------------------
// Claim state machine
//   DRAFT -> SUBMITTED -> UNDER_REVIEW -> QUERIED -> UNDER_REVIEW ...
//   SUBMITTED/UNDER_REVIEW/QUERIED -> APPROVED | PARTIALLY_APPROVED | REJECTED
//   APPROVED/PARTIALLY_APPROVED -> SETTLED -> CLOSED
//   REJECTED -> CLOSED (after appeal window / patient acknowledgement)
//   DRAFT -> CANCELLED
// ---------------------------------------------------------------------------

export const CLAIM_STATUSES = [
  'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'QUERIED', 'APPROVED',
  'PARTIALLY_APPROVED', 'REJECTED', 'SETTLED', 'CLOSED', 'CANCELLED',
] as const
export type ClaimStatus = (typeof CLAIM_STATUSES)[number]

export const CLAIM_TYPES = ['CASHLESS', 'REIMBURSEMENT'] as const
export type ClaimType = (typeof CLAIM_TYPES)[number]

export const SERVICE_TYPES = ['MEDICINE', 'CONSULT', 'LAB', 'HOSPITAL'] as const
export type ServiceType = (typeof SERVICE_TYPES)[number]

export const CLAIM_TRANSITIONS: Record<ClaimStatus, ClaimStatus[]> = {
  DRAFT: ['SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['UNDER_REVIEW', 'QUERIED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'],
  UNDER_REVIEW: ['QUERIED', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'],
  QUERIED: ['UNDER_REVIEW', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'],
  APPROVED: ['SETTLED'],
  PARTIALLY_APPROVED: ['SETTLED'],
  REJECTED: ['CLOSED'],
  SETTLED: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
}

export class InsuranceTransitionError extends Error {
  readonly code = 'INVALID_INSURANCE_TRANSITION'
  readonly status = 409
  constructor(entity: string, from: string, to: string) {
    super(`${entity} cannot move from ${from} to ${to}`)
    this.name = 'InsuranceTransitionError'
  }
}

export function canPreAuthTransition(from: string, to: string): boolean {
  const allowed = PREAUTH_TRANSITIONS[from as PreAuthStatus]
  return Boolean(allowed && allowed.includes(to as PreAuthStatus))
}

export function canClaimTransition(from: string, to: string): boolean {
  const allowed = CLAIM_TRANSITIONS[from as ClaimStatus]
  return Boolean(allowed && allowed.includes(to as ClaimStatus))
}

export function assertPreAuthTransition(from: string, to: string): void {
  if (!canPreAuthTransition(from, to)) throw new InsuranceTransitionError('Pre-auth', from, to)
}

export function assertClaimTransition(from: string, to: string): void {
  if (!canClaimTransition(from, to)) throw new InsuranceTransitionError('Claim', from, to)
}

export const DECISION_STATUSES = ['APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'] as const
export type DecisionStatus = (typeof DECISION_STATUSES)[number]
export type DecisionSource = 'TPA_CALLBACK' | 'ADMIN_MANUAL' | 'PATIENT' | 'SYSTEM'

/** Decisions only from the TPA (callback) or an admin recording one. */
export function canRecordDecision(source: DecisionSource): boolean {
  return source === 'TPA_CALLBACK' || source === 'ADMIN_MANUAL'
}

/**
 * Derive the honest decision label from amounts: an "APPROVED" decision
 * for less than the requested amount IS a partial approval, and a zero
 * approval is a rejection — whatever label the caller supplied.
 */
export function classifyApproval(
  requestedPaise: number,
  approvedPaise: number,
): DecisionStatus {
  if (!Number.isFinite(approvedPaise) || approvedPaise <= 0) return 'REJECTED'
  if (approvedPaise >= requestedPaise) return 'APPROVED'
  return 'PARTIALLY_APPROVED'
}

/** Approved amount sanity: finite, >= 0, never above requested. */
export function validateApprovedAmount(
  requestedPaise: number,
  approvedPaise: number,
): string | null {
  if (!Number.isInteger(approvedPaise) || approvedPaise < 0) {
    return 'approvedAmountPaise must be a non-negative integer (paise)'
  }
  if (approvedPaise > requestedPaise) {
    return 'approvedAmountPaise cannot exceed the requested amount'
  }
  return null
}

// ---------------------------------------------------------------------------
// Document checklist
// ---------------------------------------------------------------------------

export const DOCUMENT_TYPES = [
  'POLICY_CARD', 'ID_PROOF', 'PRESCRIPTION', 'INVOICE_BILL',
  'DISCHARGE_SUMMARY', 'LAB_REPORT', 'DOCTOR_NOTES', 'PREAUTH_APPROVAL',
  'PAYMENT_RECEIPT', 'BANK_DETAILS', 'OTHER',
] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

export interface ChecklistContext {
  claimType: ClaimType
  serviceType: ServiceType
  hasPreAuthApproval?: boolean
}

/**
 * Required documents before a claim can be submitted. Reimbursement needs
 * proof of payment + bank details; hospital claims need discharge summary;
 * cashless with a pre-auth approval letter must attach it.
 */
export function requiredDocumentsFor(ctx: ChecklistContext): DocumentType[] {
  const required = new Set<DocumentType>(['POLICY_CARD', 'ID_PROOF', 'INVOICE_BILL'])
  if (ctx.serviceType === 'MEDICINE' || ctx.serviceType === 'CONSULT') required.add('PRESCRIPTION')
  if (ctx.serviceType === 'LAB') required.add('LAB_REPORT')
  if (ctx.serviceType === 'HOSPITAL') {
    required.add('DISCHARGE_SUMMARY')
    required.add('DOCTOR_NOTES')
  }
  if (ctx.claimType === 'REIMBURSEMENT') {
    required.add('PAYMENT_RECEIPT')
    required.add('BANK_DETAILS')
  }
  if (ctx.claimType === 'CASHLESS' && ctx.hasPreAuthApproval) required.add('PREAUTH_APPROVAL')
  return [...required]
}

export interface ChecklistStatus {
  complete: boolean
  required: DocumentType[]
  present: DocumentType[]
  missing: DocumentType[]
}

export function checklistStatus(
  ctx: ChecklistContext,
  uploadedDocTypes: string[],
): ChecklistStatus {
  const required = requiredDocumentsFor(ctx)
  const uploaded = new Set(uploadedDocTypes)
  const present = required.filter((d) => uploaded.has(d))
  const missing = required.filter((d) => !uploaded.has(d))
  return { complete: missing.length === 0, required, present, missing }
}


// ---------------------------------------------------------------------------
// Claim-creation / settlement guards (security: fail closed)
// ---------------------------------------------------------------------------

export function isPreAuthApproved(status: string | null | undefined): boolean {
  return status === 'APPROVED' || status === 'PARTIALLY_APPROVED'
}

/** Approval is a STATE, never mere presence of a preAuthId. */
export function hasPreAuthApproval(
  preAuth: { status?: string | null } | null | undefined,
): boolean {
  return isPreAuthApproved(preAuth?.status)
}

export interface ClaimGuardError { code: string; message: string }

export interface ClaimCandidate {
  claimType: string
  serviceType: string
  claimedAmountPaise: number
  patientId?: string
  policyId?: string
  preAuthId?: string | null
  orderId?: string | null
  appointmentId?: string | null
  labOrderId?: string | null
}

export interface ExistingClaimLike extends ClaimCandidate {
  id?: string
  status: string
  approvedAmountPaise?: bigint | number | null
  createdAt?: Date | string | null
}

/** Amount already consuming the sum insured (approved if decided, else claimed). */
export function sumInsuredUsedPaise(existing: ExistingClaimLike[]): bigint {
  let used = 0n
  for (const c of existing) {
    if (c.status === 'CANCELLED' || c.status === 'REJECTED') continue
    const amt = c.approvedAmountPaise != null ? BigInt(c.approvedAmountPaise) : BigInt(c.claimedAmountPaise)
    if (amt > 0n) used += amt
  }
  return used
}

export const DUPLICATE_CLAIM_WINDOW_MS = 30 * 24 * 60 * 60 * 1000

/**
 * Duplicate guard: one live claim per event (pre-auth / order / appointment /
 * lab order) ever, and no identical policy+type+service+amount claim inside
 * the window. Cancelled/rejected claims do not block a genuine retry.
 */
export function findDuplicateClaim(
  existing: ExistingClaimLike[],
  candidate: ClaimCandidate,
  now: Date = new Date(),
): ExistingClaimLike | null {
  for (const c of existing) {
    if (c.status === 'CANCELLED' || c.status === 'REJECTED') continue
    const sameEvent =
      (candidate.preAuthId && c.preAuthId === candidate.preAuthId) ||
      (candidate.orderId && c.orderId === candidate.orderId) ||
      (candidate.appointmentId && c.appointmentId === candidate.appointmentId) ||
      (candidate.labOrderId && c.labOrderId === candidate.labOrderId)
    if (sameEvent) return c
    const createdMs = c.createdAt ? new Date(c.createdAt).getTime() : NaN
    if (
      c.claimType === candidate.claimType &&
      c.serviceType === candidate.serviceType &&
      Number(c.claimedAmountPaise) === Number(candidate.claimedAmountPaise) &&
      Number.isFinite(createdMs) &&
      now.getTime() - createdMs <= DUPLICATE_CLAIM_WINDOW_MS &&
      createdMs <= now.getTime()
    ) return c
  }
  return null
}

/**
 * Gate for creating (or submitting) a claim. Cashless REQUIRES an approved
 * pre-auth belonging to this patient+policy; the policy must be verified,
 * eligible and in force; the amount must fit the remaining sum insured
 * (and, for cashless, the pre-auth approved amount).
 */
export function validateClaimCreation(input: {
  candidate: ClaimCandidate
  policy: PolicyLike
  preAuth?: {
    id?: string; status?: string | null; patientId?: string; policyId?: string
    approvedAmountPaise?: bigint | number | null
  } | null
  existingClaims?: ExistingClaimLike[]
  now?: Date
}): ClaimGuardError | null {
  const now = input.now ?? new Date()
  const { candidate, policy } = input
  if (!isPolicyInForce(policy, now)) {
    return { code: 'POLICY_NOT_IN_FORCE', message: 'Policy is not in force (expired, cancelled, or not yet started)' }
  }
  if (policy.verificationStatus !== 'VERIFIED' || policy.eligibilityStatus !== 'ELIGIBLE') {
    return { code: 'POLICY_NOT_VERIFIED', message: 'Policy must be verified and eligible before a claim can be filed' }
  }
  if (!Number.isInteger(candidate.claimedAmountPaise) || candidate.claimedAmountPaise <= 0) {
    return { code: 'INVALID_CLAIM_AMOUNT', message: 'Claimed amount must be a positive integer (paise)' }
  }
  if (candidate.claimType === 'CASHLESS') {
    if (!candidate.preAuthId || !input.preAuth) {
      return { code: 'PREAUTH_REQUIRED', message: 'Cashless claim requires an approved pre-auth' }
    }
    if (
      (candidate.patientId && input.preAuth.patientId && input.preAuth.patientId !== candidate.patientId) ||
      (candidate.policyId && input.preAuth.policyId && input.preAuth.policyId !== candidate.policyId)
    ) {
      return { code: 'PREAUTH_MISMATCH', message: 'Pre-auth does not belong to this patient and policy' }
    }
    if (!hasPreAuthApproval(input.preAuth)) {
      return { code: 'PREAUTH_NOT_APPROVED', message: 'Cashless claim needs an approved pre-auth; use REIMBURSEMENT otherwise' }
    }
    if (input.preAuth.approvedAmountPaise == null) {
      return { code: 'PREAUTH_AMOUNT_UNKNOWN', message: 'Pre-auth approved amount is not recorded' }
    }
    if (BigInt(candidate.claimedAmountPaise) > BigInt(input.preAuth.approvedAmountPaise)) {
      return { code: 'CLAIM_EXCEEDS_PREAUTH', message: 'Claimed amount exceeds the pre-auth approved amount' }
    }
  }
  // REIMBURSEMENT may link a non-approved pre-auth (cashless denied, patient
  // paid) — it simply never counts as approval in the checklist.
  if (policy.sumInsuredPaise == null) {
    return { code: 'POLICY_SUM_INSURED_UNKNOWN', message: 'Sum insured is not recorded for this policy; eligibility must be re-checked' }
  }
  const remaining = BigInt(policy.sumInsuredPaise) - sumInsuredUsedPaise(input.existingClaims ?? [])
  if (BigInt(candidate.claimedAmountPaise) > remaining) {
    return { code: 'CLAIM_EXCEEDS_SUM_INSURED', message: 'Claimed amount exceeds the remaining sum insured' }
  }
  if (findDuplicateClaim(input.existingClaims ?? [], candidate, now)) {
    return { code: 'DUPLICATE_CLAIM', message: 'A claim for this event or amount already exists on this policy' }
  }
  return null
}

/** Settlement can never exceed (or exist without) the approved amount. */
export function validateSettledAmount(
  approvedAmountPaise: bigint | number | null | undefined,
  settledAmountPaise: number | null | undefined,
): string | null {
  if (approvedAmountPaise == null || BigInt(approvedAmountPaise) <= 0n) {
    return 'Claim has no approved amount to settle against'
  }
  if (settledAmountPaise == null) return null // defaults to approved amount
  if (!Number.isInteger(settledAmountPaise) || settledAmountPaise <= 0) {
    return 'settledAmountPaise must be a positive integer (paise)'
  }
  if (BigInt(settledAmountPaise) > BigInt(approvedAmountPaise)) {
    return 'settledAmountPaise cannot exceed the approved amount'
  }
  return null
}

// ---------------------------------------------------------------------------
// Insurer/TPA provider abstraction (env-gated, fail closed, strict parsing)
// ---------------------------------------------------------------------------

export interface EligibilityResult {
  eligible: boolean
  /** Insurer/TPA reference for the check — required, never invented. */
  reference: string
  sumInsuredPaise: number | null
  validTo: string | null
}

export interface SubmissionResult {
  /** Insurer/TPA reference — required, never invented. */
  reference: string
}

export interface InsuranceProvider {
  readonly config: InsuranceConfig
  checkEligibility(input: {
    insurerCode: string
    policyNumber: string
    memberId?: string | null
  }): Promise<EligibilityResult>
  submitPreAuth(input: {
    insurerCode: string
    policyNumber: string
    estimatedAmountPaise: number
    treatmentSummary: string
    diagnosisCode?: string | null
  }): Promise<SubmissionResult>
  submitClaim(input: {
    insurerCode: string
    policyNumber: string
    claimedAmountPaise: number
    claimType: ClaimType
    preAuthReference?: string | null
  }): Promise<SubmissionResult>
}

function parseEligibility(body: unknown, status: number): EligibilityResult {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b.eligible !== 'boolean' ||
      typeof b.reference !== 'string' || !b.reference.trim()) {
    throw new InsuranceProviderError(status,
      'Insurance provider returned a malformed eligibility response; treating as not verified')
  }
  return {
    eligible: b.eligible,
    reference: b.reference,
    sumInsuredPaise: typeof b.sumInsuredPaise === 'number' && Number.isFinite(b.sumInsuredPaise)
      ? Math.trunc(b.sumInsuredPaise) : null,
    validTo: typeof b.validTo === 'string' ? b.validTo : null,
  }
}

function parseSubmission(body: unknown, status: number): SubmissionResult {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b.reference !== 'string' || !b.reference.trim()) {
    throw new InsuranceProviderError(status,
      'Insurance provider returned no reference; submission is NOT confirmed')
  }
  return { reference: b.reference }
}

export function createInsuranceProvider(opts: {
  env?: Record<string, string | undefined>
  fetchFn?: typeof fetch
} = {}): InsuranceProvider {
  const env = opts.env ?? process.env
  const fetchFn = opts.fetchFn ?? fetch
  const config = getInsuranceConfig(env)

  async function call(path: string, payload: Record<string, unknown>): Promise<unknown> {
    if (!config.configured) throw new InsuranceNotConfiguredError(config.missing)
    const res = await fetchFn(`${config.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.INSURANCE_TPA_API_KEY}`,
        'X-Insurance-Provider': config.provider as string,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) {
      // Never echo provider body (may contain PHI) to clients.
      throw new InsuranceProviderError(res.status,
        `Insurance provider request failed (${res.status}); nothing was confirmed`)
    }
    return res.json().catch(() => null)
  }

  return {
    config,
    async checkEligibility(input) {
      const body = await call('/eligibility', { ...input })
      return parseEligibility(body, 200)
    },
    async submitPreAuth(input) {
      const body = await call('/pre-auths', { ...input })
      return parseSubmission(body, 200)
    },
    async submitClaim(input) {
      const body = await call('/claims', { ...input })
      return parseSubmission(body, 200)
    },
  }
}
