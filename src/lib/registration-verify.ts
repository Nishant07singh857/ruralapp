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
 * ASHA workers are like delivery: no verificationStatus column. Pending =
 * ASHA_WORKER role + inactive login + AshaWorker profile with active:false
 * (registration creates it inactive even though the model default is
 * true). An already-active profile means the request was decided.
 */
export function evaluateAshaVerifyTransition(
  user: { role: string; active: boolean; hasProfile: boolean; profileActive?: boolean } | null | undefined,
): VerifyTransition {
  if (!user) {
    return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', message: 'Registration request not found' }
  }
  if (user.role !== 'ASHA_WORKER' || !user.hasProfile) {
    return { ok: false, status: 404, code: 'REQUEST_NOT_FOUND', message: 'Registration request not found' }
  }
  if (user.active || user.profileActive) {
    return {
      ok: false, status: 409, code: 'ALREADY_DECIDED',
      message: 'This ASHA worker is already approved and active',
    }
  }
  return { ok: true }
}

/**
 * Login state for an inactive account. Only revealed AFTER the password
 * checks out, so unauthenticated probing still gets uniform
 * "Invalid credentials"; the genuine pending partner learns why they
 * cannot enter yet instead of thinking their password is wrong.
 * `rejected` (entity verificationStatus REJECTED for pharmacy/doctor/lab,
 * or a REGISTRATION_REJECTED audit row for delivery/ASHA — see login
 * route) gets a clear rejected message instead of "still waiting".
 */
export function inactiveLoginState(
  passwordValid: boolean,
  rejected = false,
): { code: string; message: string } | null {
  if (!passwordValid) return null
  if (rejected) {
    return {
      code: 'ACCOUNT_REJECTED',
      message: 'Your registration was rejected by the admin. Please contact support for help.',
    }
  }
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
  // No licence is valid for 30+ years; a far-future date (9999) is a
  // typo or a bypass attempt, not evidence.
  if (licenceExpiryDate.getTime() > now.getTime() + 30 * 365.25 * 24 * 60 * 60 * 1000) {
    return { ok: false, code: 'LICENCE_EXPIRY_TOO_FAR', message: 'Licence expiry date looks wrong; please check the date on the licence' }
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

// ---------------------------------------------------------------------------
// Delivery vehicle type (live QA defect 2026-12-21): the partner form is a
// free-text field labelled "Vehicle (Bike / Scooter / Bicycle)", but the DB
// check constraint only accepts BIKE / SCOOTER / BICYCLE / ON_FOOT — so
// typing exactly what the label shows ("Bike", "Bicycle") crashed
// registration with a 500 and lost the application. Normalize case /
// separators / common aliases server-side; anything else is a clean 400
// naming the allowed values, never a 500. Used by register-request and
// admin user creation (both write DeliveryPartnerProfile).
// ---------------------------------------------------------------------------

export const VEHICLE_TYPES = ['BIKE', 'SCOOTER', 'BICYCLE', 'ON_FOOT'] as const
export type VehicleType = (typeof VEHICLE_TYPES)[number]

const VEHICLE_ALIASES: Record<string, VehicleType> = {
  BIKE: 'BIKE', MOTORCYCLE: 'BIKE', MOTORBIKE: 'BIKE',
  SCOOTER: 'SCOOTER', MOPED: 'SCOOTER',
  BICYCLE: 'BICYCLE', CYCLE: 'BICYCLE',
  ON_FOOT: 'ON_FOOT', FOOT: 'ON_FOOT', WALKING: 'ON_FOOT', WALK: 'ON_FOOT',
}

export type VehicleVerdict =
  | { ok: true; vehicleType: VehicleType | null }
  | { ok: false; code: string; message: string }

export function normalizeVehicleType(raw: string | null | undefined): VehicleVerdict {
  const key = (raw ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (!key) return { ok: true, vehicleType: null }
  const vehicleType = VEHICLE_ALIASES[key]
  if (!vehicleType) {
    return {
      ok: false, code: 'VEHICLE_TYPE_INVALID',
      message: 'Vehicle must be one of: Bike, Scooter, Bicycle, On foot',
    }
  }
  return { ok: true, vehicleType }
}
