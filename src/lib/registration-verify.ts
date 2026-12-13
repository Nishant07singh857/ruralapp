// Registration verification state machine (papa rule: request -> admin
// verifies -> account allowed). Pure + unit-tested; routes enforce it so a
// decided request can never be silently flipped (e.g. rejecting an already
// APPROVED pharmacy would deactivate a live partner login).

export type VerifyDecision = 'APPROVED' | 'REJECTED'

export type VerifyTransition =
  | { ok: true }
  | { ok: false; status: 404 | 409; code: string; message: string }

/** Pharmacy/Doctor/Lab rows carry verificationStatus; only PENDING may move. */
export function evaluateVerifyTransition(
  currentStatus: string | null | undefined,
  decision: VerifyDecision,
): VerifyTransition {
  if (!currentStatus) {
    return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', message: 'Registration request not found' }
  }
  if (currentStatus !== 'PENDING') {
    return {
      ok: false, status: 409, code: 'ALREADY_DECIDED',
      message: `This request was already ${currentStatus.toLowerCase()} and cannot be changed here`,
    }
  }
  void decision
  return { ok: true }
}

/**
 * Delivery partners have no verificationStatus column: pending = partner
 * role + inactive login + profile row. Anything else is not a pending
 * delivery request (guards against toggling an arbitrary user's active flag).
 */
export function evaluateDeliveryVerifyTransition(
  user: { role: string; active: boolean; hasProfile: boolean } | null | undefined,
): VerifyTransition {
  if (!user) {
    return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', message: 'Registration request not found' }
  }
  if (user.role !== 'DELIVERY_PARTNER' || !user.hasProfile) {
    return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', message: 'Registration request not found' }
  }
  if (user.active) {
    return {
      ok: false, status: 409, code: 'ALREADY_DECIDED',
      message: 'This delivery partner is already approved and active',
    }
  }
  return { ok: true }
}

/**
 * Login state for an inactive account. Only revealed AFTER the password
 * checks out, so unauthenticated probing still gets uniform
 * "Invalid credentials"; the genuine pending partner learns why they
 * cannot enter yet instead of thinking their password is wrong.
 */
export function inactiveLoginState(passwordValid: boolean): { code: string; message: string } | null {
  if (!passwordValid) return null
  return {
    code: 'ACCOUNT_PENDING_VERIFICATION',
    message: 'Your registration is waiting for admin verification. You will be able to log in once it is approved.',
  }
}
