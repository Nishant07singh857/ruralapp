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
// Until then every field is null and the UI shows an honest
// OWNER-TO-FILL placeholder — never an invented entity, GSTIN, address,
// officer, mailbox or jurisdiction (these were previously fabricated in
// the legal copy; see git history / audit item 24).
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
  /** Field keys still OWNER-TO-FILL, for ops visibility. */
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

function clean(v: string | undefined): string | null {
  const t = v?.trim()
  return t ? t : null
}

export function legalEntityDetails(
  env: Record<string, string | undefined> = process.env,
): LegalEntityDetails {
  const fields = Object.fromEntries(
    Object.entries(LEGAL_ENV_VARS).map(([field, envVar]) => [field, clean(env[envVar])]),
  ) as Omit<LegalEntityDetails, 'configured' | 'missing'>
  const missing = Object.entries(fields)
    .filter(([, v]) => !v)
    .map(([k]) => k)
  return { ...fields, configured: missing.length === 0, missing }
}

/**
 * DPDP notice-version stamp recorded with every consent grant/revoke
 * (AuditLog metadata, see src/lib/consent.ts). Structure only: the
 * version value itself is OWNER-TO-FILL (lawyer-reviewed notice), so
 * until the owner publishes it this honestly stamps null + pending —
 * a consent recorded today can never be misread as consent to a notice
 * version that did not exist.
 */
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
