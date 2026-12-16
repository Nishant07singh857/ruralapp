// Sensitive admin actions (HIGH item 21): explicit typed confirmation +
// reason + idempotency key + maker-checker, on top of the MFA step-up gate
// (admin-mfa-gate). Pure logic only; routes enforce and audit.
//
// Maker-checker reality: Settlement.generatedBy and
// DataRightsRequest.reviewedBy record the maker/approver. When a second
// active admin exists, the maker may NOT also be the checker (payout
// approver / erasure executor). When the maker is the ONLY active admin,
// blocking would deadlock money/erasure forever, so the action proceeds
// with confirmation+MFA+idempotency+audit and the residual is surfaced
// (singleAdminResidual) in the audit metadata and API response — never
// silently claimed as maker-checker.

export const CONFIRM_PHRASES = {
  payoutApprove: 'APPROVE PAYOUT',
  erasureExecute: 'EXECUTE ERASURE',
  createPrivilegedId: 'CREATE PRIVILEGED ID',
} as const

export type SensitiveVerdict =
  | { ok: true; reason: string; idempotencyKey: string }
  | { ok: false; code: string; message: string; expectedConfirmText: string }

export interface SensitiveActionInput {
  confirmText?: string | null
  reason?: string | null
  idempotencyKey?: string | null
}

/** Typed confirmation (exact phrase), a real reason, and an idempotency key. */
export function validateSensitiveAction(
  input: SensitiveActionInput,
  expectedConfirmText: string,
): SensitiveVerdict {
  const fail = (code: string, message: string): SensitiveVerdict => ({
    ok: false, code, message, expectedConfirmText,
  })
  if ((input.confirmText ?? '').trim() !== expectedConfirmText) {
    return fail(
      'CONFIRMATION_REQUIRED',
      `Type "${expectedConfirmText}" to confirm this action. Nothing was done.`,
    )
  }
  const reason = (input.reason ?? '').trim()
  if (reason.length < 8) {
    return fail('REASON_REQUIRED', 'A reason of at least 8 characters is required and is audit-logged.')
  }
  if (reason.length > 500) return fail('REASON_TOO_LONG', 'Reason must be at most 500 characters.')
  const idempotencyKey = (input.idempotencyKey ?? '').trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(idempotencyKey)) {
    return fail('IDEMPOTENCY_KEY_REQUIRED', 'A valid idempotencyKey (8-128 chars) is required; reuse it only to retry the same attempt.')
  }
  return { ok: true, reason, idempotencyKey }
}

export type MakerCheckerVerdict =
  | { ok: true; makerChecker: 'distinct' | 'no-maker-recorded' | 'single-admin-residual'; singleAdminResidual: boolean }
  | { ok: false; code: 'MAKER_CHECKER_REQUIRED'; message: string }

/**
 * @param eligibleCheckerCount active admins OTHER than the actor who could
 * act as checker. Maker == actor + another admin exists => blocked.
 */
export function makerCheckerVerdict(input: {
  actorId: string
  makerId?: string | null
  eligibleCheckerCount: number
}): MakerCheckerVerdict {
  if (!input.makerId) {
    return { ok: true, makerChecker: 'no-maker-recorded', singleAdminResidual: false }
  }
  if (input.makerId !== input.actorId) {
    return { ok: true, makerChecker: 'distinct', singleAdminResidual: false }
  }
  if (input.eligibleCheckerCount > 0) {
    return {
      ok: false,
      code: 'MAKER_CHECKER_REQUIRED',
      message: 'Maker-checker: you created/approved this item, so a different admin must complete it.',
    }
  }
  return { ok: true, makerChecker: 'single-admin-residual', singleAdminResidual: true }
}

// --- Legal hold (erasure) ---------------------------------------------------
// No LegalHold model exists yet (schema proposal in the HIGH-21 report).
// Until it lands, holds are recorded as audit events by ops/legal:
// LEGAL_HOLD_PLACED / LEGAL_HOLD_RELEASED against the Patient, User or
// DataRightsRequest. Latest event wins; a placed hold blocks EXECUTE.

export const LEGAL_HOLD_PLACED = 'LEGAL_HOLD_PLACED'
export const LEGAL_HOLD_RELEASED = 'LEGAL_HOLD_RELEASED'

export function evaluateLegalHold(
  events: Array<{ action: string; createdAt: Date | string }>,
): { held: boolean; since: string | null } {
  const relevant = events
    .filter((e) => e.action === LEGAL_HOLD_PLACED || e.action === LEGAL_HOLD_RELEASED)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  const last = relevant[relevant.length - 1]
  if (!last || last.action === LEGAL_HOLD_RELEASED) return { held: false, since: null }
  return { held: true, since: new Date(last.createdAt).toISOString() }
}

/** Audit-metadata fragment proving an idempotency key was already claimed. */
export function idempotencyMetadataNeedle(idempotencyKey: string): string {
  return `"idempotencyKey":${JSON.stringify(idempotencyKey)}`
}
