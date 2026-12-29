// Single source of truth for published legal details (audit D-18/C-H08).
//
// Every legal surface (public /legal/* pages and the in-app LegalDialog,
// both rendered by src/components/app/common/legal.tsx) reads entity
// name, registered address, GSTIN, grievance officer, jurisdiction /
// arbitration seat, support + security contacts, domain and the DPDP
// privacy-notice version from HERE — nowhere else. Values come from
// NEXT_PUBLIC_LEGAL_* env vars set by the owner with the REAL registered
// details before launch.
//
// Owner-published details (provided by Nishant Singh, 2026-12-29) are
// the defaults below; NEXT_PUBLIC_LEGAL_* env vars override them.
// NIRVYA has no GSTIN, so gstin stays null and its row is hidden —
// never an invented tax number.
//
// NEXT_PUBLIC_ because legal pages render client-side; these are public
// publication details by design (they must be published to users).
// The server-side grievance officer (src/lib/data-rights.ts) falls back
// to the same NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_* values, so the owner
// fills ONE set of vars; GRIEVANCE_OFFICER_* remains as a server-only
// override.

export interface LegalEntityDetails {
  entityName: string | null
  registeredAddress: string | null
  gstin: string | null
  grievanceOfficerName: string | null
  grievanceOfficerEmail: string | null
  grievanceOfficerPhone: string | null
  /** Court place / arbitration seat named in the terms. */
  jurisdiction: string | null
  supportEmail: string | null
  securityEmail: string | null
  /** Public website domain the legal pages cover. */
  domain: string | null
  /** DPDP consent/privacy notice version, e.g. "1.0" (owner/lawyer set). */
  noticeVersion: string | null
  /** Date that notice version took effect, e.g. "2027-01-15". */
  noticeEffectiveDate: string | null
  /** True only when every field the owner must publish is present. */
  configured: boolean
  /** Required field keys still unpublished, for ops visibility. */
  missing: string[]
}

/** Env var for each publishable field — the owner's fill-in list. */
export const LEGAL_ENV_VARS: Record<
  Exclude<keyof LegalEntityDetails, 'configured' | 'missing'>,
  string
> = {
  entityName: 'NEXT_PUBLIC_LEGAL_ENTITY_NAME',
  registeredAddress: 'NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS',
  gstin: 'NEXT_PUBLIC_LEGAL_GSTIN',
  grievanceOfficerName: 'NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME',
  grievanceOfficerEmail: 'NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_EMAIL',
  grievanceOfficerPhone: 'NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_PHONE',
  jurisdiction: 'NEXT_PUBLIC_LEGAL_JURISDICTION',
  supportEmail: 'NEXT_PUBLIC_LEGAL_SUPPORT_EMAIL',
  securityEmail: 'NEXT_PUBLIC_LEGAL_SECURITY_EMAIL',
  domain: 'NEXT_PUBLIC_LEGAL_DOMAIN',
  noticeVersion: 'NEXT_PUBLIC_LEGAL_NOTICE_VERSION',
  noticeEffectiveDate: 'NEXT_PUBLIC_LEGAL_NOTICE_EFFECTIVE_DATE',
}

/** Owner-published legal details (2026-12-29). Env vars override. */
export const PUBLISHED_LEGAL_DETAILS: Omit<LegalEntityDetails, 'configured' | 'missing'> = {
  entityName: 'NIRVYA (proprietorship, Udyam registered) — proprietor Nishant Singh',
  registeredAddress: 'Gurugram, Haryana — 122001',
  gstin: null,
  grievanceOfficerName: 'Nishant Singh',
  grievanceOfficerEmail: 'support@nirvyatech.in',
  grievanceOfficerPhone: '+91 6387672637',
  jurisdiction: 'Gurugram, Haryana',
  supportEmail: 'support@nirvyatech.in',
  securityEmail: 'support@nirvyatech.in',
  domain: 'swasth-b1kz.onrender.com',
  noticeVersion: '1.0',
  noticeEffectiveDate: '2026-12-29',
}

/** Fields that may legitimately be absent (no GSTIN = no row shown). */
const OPTIONAL_FIELDS = new Set(['gstin'])

function clean(v: string | undefined): string | null {
  const t = v?.trim()
  return t ? t : null
}

export function legalEntityDetails(
  env: Record<string, string | undefined> = process.env,
): LegalEntityDetails {
  const fields = Object.fromEntries(
    Object.entries(LEGAL_ENV_VARS).map(([field, envVar]) => [
      field,
      clean(env[envVar]) ??
        PUBLISHED_LEGAL_DETAILS[field as keyof typeof PUBLISHED_LEGAL_DETAILS],
    ]),
  ) as Omit<LegalEntityDetails, 'configured' | 'missing'>
  const missing = Object.entries(fields)
    .filter(([k, v]) => !v && !OPTIONAL_FIELDS.has(k))
    .map(([k]) => k)
  return { ...fields, configured: missing.length === 0, missing }
}

/**
 * DPDP notice-version stamp recorded with every consent grant/revoke
 * (AuditLog metadata, see src/lib/consent.ts). Structure only: the
 * version value is the owner-published notice version above.
 */
/**
 * Public support contact (report §3.6: a user stuck at login had no
 * public support path). Structure only — values are owner-published
 * env vars, never invented here:
 *   NEXT_PUBLIC_LEGAL_SUPPORT_EMAIL  (shared with legal pages above)
 *   NEXT_PUBLIC_LEGAL_SUPPORT_PHONE  (optional, e.g. a helpline)
 *   NEXT_PUBLIC_LEGAL_SUPPORT_HOURS  (optional, free text as published)
 * Deliberately NOT part of `configured`/`missing`: a support phone is
 * optional (email-only support is legitimate), so it must not block
 * the legal-entity completeness signal. Malformed values are dropped
 * to null rather than rendered as a broken mailto:/tel: link.
 */
export interface SupportContact {
  email: string | null
  phone: string | null
  /** tel: href value (digits/+ only), null when phone is null. */
  phoneHref: string | null
  hours: string | null
  /** True when at least one real contact channel is published. */
  published: boolean
}

export const SUPPORT_ENV_VARS = {
  email: 'NEXT_PUBLIC_LEGAL_SUPPORT_EMAIL',
  phone: 'NEXT_PUBLIC_LEGAL_SUPPORT_PHONE',
  hours: 'NEXT_PUBLIC_LEGAL_SUPPORT_HOURS',
} as const

export function supportContact(
  env: Record<string, string | undefined> = process.env,
): SupportContact {
  const rawEmail = clean(env[SUPPORT_ENV_VARS.email]) ?? PUBLISHED_LEGAL_DETAILS.supportEmail
  const email = rawEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) ? rawEmail : null
  const rawPhone = clean(env[SUPPORT_ENV_VARS.phone]) ?? PUBLISHED_LEGAL_DETAILS.grievanceOfficerPhone
  const digits = rawPhone?.replace(/[^\d+]/g, '') ?? ''
  const phone = rawPhone && /^\+?\d{10,15}$/.test(digits) ? rawPhone : null
  return {
    email,
    phone,
    phoneHref: phone ? digits : null,
    hours: clean(env[SUPPORT_ENV_VARS.hours]),
    published: Boolean(email || phone),
  }
}

export function legalNoticeStamp(
  env: Record<string, string | undefined> = process.env,
): { noticeVersion: string | null; noticeEffectiveDate: string | null; noticePending: boolean } {
  const { noticeVersion, noticeEffectiveDate } = legalEntityDetails(env)
  return {
    noticeVersion,
    noticeEffectiveDate,
    noticePending: !noticeVersion || !noticeEffectiveDate,
  }
}
