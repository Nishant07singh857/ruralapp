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

// ---------------------------------------------------------------------------
// Licence gate for APPROVAL / login activation (security fix 2026-12-16).
// A pharmacy/doctor/lab may be approved (and its login activated) ONLY with
// a licence number, a FUTURE licence expiry and a licence document on
// record — supplied at registration or by the verifying admin in the
// approval body. Missing/expired evidence fails closed; there is no
// "approve now, collect licence later" path.
// ---------------------------------------------------------------------------

export interface LicenceEvidence {
  licenceNumber?: string | null
  /** Legacy column names carrying the same number. */
  drugLicenseNumber?: string | null
  licenseNumber?: string | null
  registrationNumber?: string | null
  licenceExpiryDate?: Date | string | number | null
  licenceDocumentUrl?: string | null
}

export type LicenceApprovalVerdict =
  | { ok: true; licenceNumber: string; licenceExpiryDate: Date; licenceDocumentUrl: string }
  | { ok: false; code: string; message: string }

/** Merge admin-supplied evidence over the stored record (admin wins). */
export function mergeLicenceEvidence(
  stored: LicenceEvidence | null | undefined,
  supplied: LicenceEvidence | null | undefined,
): LicenceEvidence {
  const pick = <T,>(a: T | null | undefined, b: T | null | undefined): T | null | undefined =>
    a !== undefined && a !== null && a !== '' ? a : b
  return {
    licenceNumber: pick(supplied?.licenceNumber, stored?.licenceNumber),
    drugLicenseNumber: stored?.drugLicenseNumber,
    licenseNumber: stored?.licenseNumber,
    registrationNumber: stored?.registrationNumber,
    licenceExpiryDate: pick(supplied?.licenceExpiryDate, stored?.licenceExpiryDate),
    licenceDocumentUrl: pick(supplied?.licenceDocumentUrl, stored?.licenceDocumentUrl),
  }
}

export function evaluateLicenceApproval(
  evidence: LicenceEvidence,
  now: Date = new Date(),
): LicenceApprovalVerdict {
  const licenceNumber = (
    evidence.licenceNumber ||
    evidence.drugLicenseNumber ||
    evidence.licenseNumber ||
    evidence.registrationNumber ||
    ''
  ).toString().trim()
  if (!licenceNumber) {
    return { ok: false, code: 'LICENCE_NUMBER_REQUIRED', message: 'Licence number is required before approval' }
  }
  const rawExpiry = evidence.licenceExpiryDate
  const licenceExpiryDate = rawExpiry ? new Date(rawExpiry as never) : null
  if (!licenceExpiryDate || Number.isNaN(licenceExpiryDate.getTime())) {
    return { ok: false, code: 'LICENCE_EXPIRY_REQUIRED', message: 'Licence expiry date is required before approval' }
  }
  if (licenceExpiryDate.getTime() <= now.getTime()) {
    return { ok: false, code: 'LICENCE_EXPIRED', message: 'Licence expiry date is in the past; cannot approve' }
  }
  const licenceDocumentUrl = (evidence.licenceDocumentUrl || '').toString().trim()
  if (!licenceDocumentUrl) {
    return { ok: false, code: 'LICENCE_DOCUMENT_REQUIRED', message: 'Licence document is required before approval' }
  }
  return { ok: true, licenceNumber, licenceExpiryDate, licenceDocumentUrl }
}

/**
 * Registration-time submission check: the same evidence must be collected
 * up front (number + future expiry + document) so the admin queue never
 * holds an approvable-looking request with nothing to verify against.
 */
export function evaluateLicenceSubmission(
  evidence: LicenceEvidence,
  now: Date = new Date(),
): LicenceApprovalVerdict {
  return evaluateLicenceApproval(evidence, now)
}
