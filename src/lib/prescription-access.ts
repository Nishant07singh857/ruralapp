// Prescription creation authority (HIGH item 17).
//
// Fail-closed rules enforced by POST /api/v1/prescriptions:
//  - A patient upload is UNVERIFIED and carries no server-trusted
//    attribution: doctorName, routed pharmacy and discount supplied by
//    the patient are stripped, never stored.
//  - A doctor may issue a VERIFIED prescription only for their OWN
//    patient: an existing appointment, an active patient consent naming
//    this doctor, or a prior prescription by this doctor for the
//    patient. No relationship => no prescription (first contact goes
//    through the patient-OTP link flow, item 27).
//  - Discount is a commercial/pharmacy decision: only ADMIN may set it
//    at creation; doctor/patient supplied values are stripped.

export interface RelationshipAppointment { doctorId: string; status: string }
export interface RelationshipConsent {
  granteeId: string
  granteeType: string
  scope: string
  status: string
  expiresAt: Date | string | null
  revokedAt: Date | string | null
}

/** Appointment statuses that evidence a real doctor-patient relationship. */
export const RELATIONSHIP_APPOINTMENT_STATUSES = [
  'SCHEDULED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED',
] as const

/** Consent scopes that authorise this doctor to treat/prescribe. */
export const DOCTOR_TREATMENT_CONSENT_SCOPES = [
  'CONSULT', 'PRESCRIPTIONS', 'HEALTH_RECORDS', 'ALL',
] as const

export function hasDoctorPatientRelationship(args: {
  doctorId: string
  appointments: RelationshipAppointment[]
  consents: RelationshipConsent[]
  priorPrescriptionCount: number
  now?: Date
}): boolean {
  const now = args.now ?? new Date()
  if (args.appointments.some(
    (a) => a.doctorId === args.doctorId &&
      (RELATIONSHIP_APPOINTMENT_STATUSES as readonly string[]).includes(a.status),
  )) return true
  if (args.consents.some(
    (c) => c.granteeType === 'DOCTOR' && c.granteeId === args.doctorId &&
      (DOCTOR_TREATMENT_CONSENT_SCOPES as readonly string[]).includes(c.scope) &&
      c.status === 'ACTIVE' && !c.revokedAt &&
      (!c.expiresAt || new Date(c.expiresAt).getTime() > now.getTime()),
  )) return true
  return args.priorPrescriptionCount > 0
}

export interface SanitizedPrescriptionCreate {
  doctorName: string | null
  routedPharmacyId: string | null
  /** paise; 0 unless an admin explicitly set a discount */
  discountAmountPaise: bigint
}

/**
 * Strip client-supplied attribution/commercial fields by role.
 * `serverDoctorName` is the prescribing doctor's name from the DB
 * (doctor role only); the request body's doctorName is never trusted
 * except from an admin recording an external prescription.
 */
export function sanitizePrescriptionCreate(args: {
  role: string
  bodyDoctorName?: string | null
  bodyRoutedPharmacyId?: string | null
  bodyDiscountAmountPaise?: number | null
  bodyDiscountAmountRupees?: number | null
  serverDoctorName?: string | null
  toPaise: (rupees: number) => bigint
}): SanitizedPrescriptionCreate {
  const isAdmin = args.role === 'ADMIN' || args.role === 'SUPER_ADMIN'
  if (args.role === 'PATIENT') {
    return { doctorName: null, routedPharmacyId: null, discountAmountPaise: 0n }
  }
  if (args.role === 'DOCTOR') {
    return {
      doctorName: args.serverDoctorName ?? null,
      // Routing is validated against doctor-owned pharmacies by the route.
      routedPharmacyId: args.bodyRoutedPharmacyId || null,
      discountAmountPaise: 0n,
    }
  }
  if (isAdmin) {
    const discount = args.bodyDiscountAmountPaise != null && Number.isSafeInteger(args.bodyDiscountAmountPaise)
      ? BigInt(Math.max(0, args.bodyDiscountAmountPaise))
      : Number.isFinite(Number(args.bodyDiscountAmountRupees)) && Number(args.bodyDiscountAmountRupees) > 0
        ? args.toPaise(Number(args.bodyDiscountAmountRupees))
        : 0n
    return {
      doctorName: args.serverDoctorName ?? args.bodyDoctorName ?? null,
      routedPharmacyId: args.bodyRoutedPharmacyId || null,
      discountAmountPaise: discount,
    }
  }
  return { doctorName: null, routedPharmacyId: null, discountAmountPaise: 0n }
}
