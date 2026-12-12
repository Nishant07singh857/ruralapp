// Licence verification helpers (foundation phase).
//
// Pharmacy / Doctor / Lab each carry verificationStatus
// (PENDING | APPROVED | REJECTED) plus licenceNumber / licenceDocumentUrl /
// licenceExpiryDate / verifiedBy / verifiedAt / rejectionReason.
// PharmacyLicense carries the same verification fields with
// licenseNumber / documentUrl / validUntil.
//
// Enforcement rule: an entity may trade (receive orders / appointments /
// lab orders) only when verificationStatus === 'APPROVED' and its licence
// is not expired. A missing expiry date on a legacy APPROVED row is
// treated as "not expired" for trading (seed/legacy rows predate the
// licence columns) but is reported as MISSING by licenceExpiryState() so
// the expiry-reminder job can chase it; NEW admin approvals require a
// licence number and a future expiry date (see admin verify endpoints).

export interface LicenceFields {
  verificationStatus?: string | null
  licenceExpiryDate?: Date | string | null
  /** PharmacyLicense uses validUntil instead of licenceExpiryDate. */
  validUntil?: Date | string | null
  licenceNumber?: string | null
  /** Legacy column names. */
  drugLicenseNumber?: string | null
  licenseNumber?: string | null
  registrationNumber?: string | null
}

export type LicenceExpiryState = 'MISSING' | 'EXPIRED' | 'EXPIRING_SOON' | 'VALID'

export const LICENCE_EXPIRY_WARNING_DAYS = 30

function expiryOf(entity: LicenceFields): Date | null {
  const raw = entity.licenceExpiryDate ?? entity.validUntil ?? null
  if (!raw) return null
  const d = raw instanceof Date ? raw : new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

export function licenceNumberOf(entity: LicenceFields): string | null {
  return (
    entity.licenceNumber ||
    entity.drugLicenseNumber ||
    entity.licenseNumber ||
    entity.registrationNumber ||
    null
  )
}

export function licenceExpiryState(
  entity: LicenceFields,
  now: Date = new Date(),
  warningDays: number = LICENCE_EXPIRY_WARNING_DAYS,
): LicenceExpiryState {
  const expiry = expiryOf(entity)
  if (!expiry) return 'MISSING'
  if (expiry.getTime() <= now.getTime()) return 'EXPIRED'
  if (expiry.getTime() - now.getTime() <= warningDays * 24 * 60 * 60 * 1000) {
    return 'EXPIRING_SOON'
  }
  return 'VALID'
}

/** True when the entity is approved and its licence is not expired. */
export function isLicenceValid(entity: LicenceFields, now: Date = new Date()): boolean {
  if (entity.verificationStatus !== 'APPROVED') return false
  return licenceExpiryState(entity, now) !== 'EXPIRED'
}

/**
 * Null when the entity may trade; otherwise a client-safe reason.
 * `label` is e.g. 'Pharmacy' / 'Doctor' / 'Lab'.
 */
export function licenceBlockReason(
  entity: LicenceFields,
  label: string,
  now: Date = new Date(),
): string | null {
  if (entity.verificationStatus !== 'APPROVED') {
    return `${label} is not verified (status: ${entity.verificationStatus || 'PENDING'})`
  }
  if (licenceExpiryState(entity, now) === 'EXPIRED') {
    return `${label} licence has expired`
  }
  return null
}

// ---------- Public selects ----------
// Licence numbers/documents, bank details, verifier ids and rejection
// reasons are never exposed on patient/delivery-facing payloads.

export const pharmacyPublicSelect = {
  id: true, name: true, ownerName: true, address: true, pincode: true,
  city: true, state: true, latitude: true, longitude: true,
  operatingHours: true, serviceRadiusKm: true, rating: true,
  verificationStatus: true, verifiedAt: true, createdAt: true, updatedAt: true,
} as const

export const labPublicSelect = {
  id: true, name: true, ownerName: true, address: true, pincode: true,
  city: true, state: true, latitude: true, longitude: true,
  operatingHours: true, serviceRadiusKm: true, homeCollection: true,
  rating: true, verificationStatus: true, verifiedAt: true,
  createdAt: true, updatedAt: true,
} as const

export const doctorPublicSelect = {
  id: true, userId: true, specialty: true, qualification: true,
  experienceYears: true, consultationFee: true, languages: true,
  verificationStatus: true, rating: true, createdAt: true,
} as const
