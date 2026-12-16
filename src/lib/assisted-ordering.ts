// Assisted ordering (10/10 GAPS): ASHA worker / pharmacy staff creates a
// medicine request ON BEHALF of a patient, but it only becomes a real
// (broadcast) request after the patient proves consent with an OTP sent to
// THE PATIENT'S OWN phone. The assistant never learns the OTP from us; the
// patient reads it out / enters it in front of the assistant — that act is
// the consent. Rules that make this safe rather than an impersonation hole:
//   * Request is created PENDING_CONSENT: not broadcast, not visible to
//     pharmacies (broadcast targets are only created after verification).
//   * OTP is bound to the exact request payload (hash below): changing the
//     medicine/quantity after consent invalidates it — a new OTP is needed.
//   * OTP: 6 digits, 5-min expiry, max 5 attempts, single-use, stored only
//     as a bcrypt hash inside a DomainEvent (no schema change; see
//     docs/CONSULT_ASSISTED.md). Fail-closed when SMS is not configured:
//     no OTP, no request activation, honest 503.
//   * Every step is audit-logged (assistant id, patient id, request id);
//     the patient gets an in-app notification + the request appears in
//     their own list, so assisted orders are never invisible to them.
//   * Schedule H/H1 gating is unchanged: assisted requests go through the
//     same prescription/gate flow as self-service ones.

import crypto from 'crypto'

export const ASSISTANT_ROLES = ['PHARMACY_ADMIN', 'PHARMACIST', 'ASHA_WORKER', 'SUPPORT_AGENT'] as const
export type AssistantRole = (typeof ASSISTANT_ROLES)[number]

export function isAssistantRole(role: string): role is AssistantRole {
  return (ASSISTANT_ROLES as readonly string[]).includes(role)
}

export const ASSISTED_OTP_TTL_SEC = 300
export const ASSISTED_OTP_MAX_ATTEMPTS = 5
export const ASSISTED_PENDING_STATUS = 'PENDING_CONSENT'

export interface AssistedPayload {
  patientId: string
  medicineName: string
  medicineId?: string | null
  quantity: number
  prescriptionId?: string | null
  pincode?: string | null
}

/** Consent is bound to exactly this payload. */
export function assistedPayloadHash(p: AssistedPayload): string {
  const canonical = JSON.stringify({
    patientId: p.patientId,
    medicineName: p.medicineName.trim().toLowerCase(),
    medicineId: p.medicineId ?? null,
    quantity: p.quantity,
    prescriptionId: p.prescriptionId ?? null,
    pincode: p.pincode ?? null,
  })
  return crypto.createHash('sha256').update(`assisted-consent:${canonical}`).digest('hex')
}

export type AssistedState =
  | 'PENDING_CONSENT' | 'CONSENTED' | 'EXPIRED' | 'LOCKED' | 'CANCELLED' | 'UNKNOWN'

/** MedicineRequest statuses that only exist AFTER patient OTP consent. */
export const ASSISTED_CONSENTED_STATUSES = ['OPEN', 'RESPONDED', 'SELECTED'] as const

export interface AssistedOtpRecord {
  payloadHash: string
  expiresAt: string // ISO
  attempts: number
  consumedAt?: string | null
}

export function assistedState(
  requestStatus: string,
  otp: AssistedOtpRecord | null,
  now: Date = new Date(),
): AssistedState {
  if (requestStatus === 'CANCELLED' || requestStatus === 'EXPIRED') return 'CANCELLED'
  // Fail closed: only a known post-consent status reads as CONSENTED. An
  // unrecognised status (typo, new lifecycle state, corrupt row) is
  // UNKNOWN — never silently treated as patient consent.
  if ((ASSISTED_CONSENTED_STATUSES as readonly string[]).includes(requestStatus)) return 'CONSENTED'
  if (requestStatus !== ASSISTED_PENDING_STATUS) return 'UNKNOWN'
  if (!otp) return 'EXPIRED'
  if (otp.consumedAt) return 'CONSENTED'
  if (otp.attempts >= ASSISTED_OTP_MAX_ATTEMPTS) return 'LOCKED'
  if (new Date(otp.expiresAt).getTime() <= now.getTime()) return 'EXPIRED'
  return 'PENDING_CONSENT'
}

/** Pure pre-check before the (async) bcrypt compare. */
export function assistedVerifyPrecheck(
  requestStatus: string,
  otp: AssistedOtpRecord | null,
  currentPayloadHash: string,
  now: Date = new Date(),
): { ok: true } | { ok: false; code: string; message: string } {
  const state = assistedState(requestStatus, otp, now)
  if (state === 'CONSENTED') return { ok: false, code: 'ALREADY_CONSENTED', message: 'Patient consent already recorded for this request.' }
  if (state === 'CANCELLED') return { ok: false, code: 'REQUEST_CANCELLED', message: 'This assisted request was cancelled.' }
  if (state === 'UNKNOWN') return { ok: false, code: 'REQUEST_STATUS_UNKNOWN', message: 'This assisted request is in an unrecognised state. Start a new assisted request.' }
  if (state === 'LOCKED') return { ok: false, code: 'OTP_LOCKED', message: 'Too many wrong OTP attempts. Start a new assisted request.' }
  if (state === 'EXPIRED' || !otp) return { ok: false, code: 'OTP_EXPIRED', message: 'OTP expired. Start a new assisted request to send a fresh OTP.' }
  if (otp.payloadHash !== currentPayloadHash) {
    return { ok: false, code: 'CONSENT_PAYLOAD_CHANGED', message: 'Request details changed after the OTP was sent. A fresh patient OTP is required.' }
  }
  return { ok: true }
}
