// DPDP Act 2023 consent enforcement (90-day partition D).
//
// Consent rows live in the existing Consent table (patientId, granteeId,
// granteeType, scope, status, expiresAt, revokedAt). Purposes map to scopes:
//   PRESCRIPTION_SHARE  -> PRESCRIPTION_SHARE:<prescriptionId> (single-Rx
//                          share, least privilege) | PRESCRIPTIONS |
//                          HEALTH_RECORDS | ALL (patient-granted category
//                          consent; grantee must match in every case)
//   LAB_SHARE           -> LAB_REPORTS   | HEALTH_RECORDS | ALL (grantee must match)
//   HEALTH_RECORDS_SHARE-> HEALTH_RECORDS | ALL                 (grantee must match)
//   AI_PROCESSING       -> AI_PROCESSING only, granteeType AI_PROVIDER AND
//                          granteeId exactly AI_PROVIDER_GRANTEE_ID (bound;
//                          a consent row naming some other AI grantee does
//                          not authorise this platform's AI provider, and a
//                          blanket ALL health-records consent does NOT imply
//                          consent to send PHI to an AI provider)
//   MARKETING           -> MARKETING only, granteeType PLATFORM AND
//                          granteeId exactly PLATFORM_GRANTEE_ID (bound, like
//                          AI_PROCESSING; a PLATFORM row naming another
//                          grantee id does not authorise platform marketing.
//                          Transactional care messages are not marketing and
//                          do not need this; promotional ones do)
//
// Revocation propagation: checkConsent reads the DB on EVERY call. There is
// deliberately no cache — a revoked/expired consent stops working on the next
// request. Grant/revoke write ConsentEvent + AuditLog rows.

import { legalNoticeStamp } from './legal-entity'

/** DPDP notice version in force (owner-published, see legal-entity.ts). */
export { legalNoticeStamp }

export type ConsentPurpose =
  | 'PRESCRIPTION_SHARE'
  | 'LAB_SHARE'
  | 'HEALTH_RECORDS_SHARE'
  | 'AI_PROCESSING'
  | 'MARKETING'

export const CONSENT_PURPOSES: ConsentPurpose[] = [
  'PRESCRIPTION_SHARE', 'LAB_SHARE', 'HEALTH_RECORDS_SHARE', 'AI_PROCESSING', 'MARKETING',
]

/** Fixed grantee ids for platform-level purposes (no real entity row). */
export const PLATFORM_GRANTEE_ID = 'platform'
export const AI_PROVIDER_GRANTEE_ID = 'ai-provider'

export const PURPOSE_SCOPES: Record<ConsentPurpose, string[]> = {
  PRESCRIPTION_SHARE: ['PRESCRIPTIONS', 'HEALTH_RECORDS', 'ALL'],
  LAB_SHARE: ['LAB_REPORTS', 'HEALTH_RECORDS', 'ALL'],
  HEALTH_RECORDS_SHARE: ['HEALTH_RECORDS', 'ALL'],
  AI_PROCESSING: ['AI_PROCESSING'],
  MARKETING: ['MARKETING'],
}

/** Purposes bound to one exact platform grantee (type + id). */
const PURPOSE_BOUND_GRANTEE: Partial<Record<ConsentPurpose, { type: string; id: string }>> = {
  AI_PROCESSING: { type: 'AI_PROVIDER', id: AI_PROVIDER_GRANTEE_ID },
  MARKETING: { type: 'PLATFORM', id: PLATFORM_GRANTEE_ID },
}

export interface ConsentRow {
  id: string
  patientId: string
  granteeId: string
  granteeType: string
  scope: string
  status: string
  expiresAt: Date | string | null
  revokedAt: Date | string | null
}

export interface ConsentDecision {
  allowed: boolean
  /** CONSENT_GRANTED | CONSENT_MISSING | CONSENT_REVOKED | CONSENT_EXPIRED | CONSENT_SCOPE_MISMATCH */
  reason: string
  consentId?: string
}

export interface GranteeRef { type: string; id: string; resourceId?: string }

/** Stored Consent.scope for sharing ONE prescription (never the whole file). */
export function prescriptionShareScope(prescriptionId: string): string {
  return `PRESCRIPTION_SHARE:${prescriptionId}`
}

function scopeMatchesPurpose(scope: string, purpose: ConsentPurpose, grantee?: GranteeRef): boolean {
  if (PURPOSE_SCOPES[purpose].includes(scope)) return true
  // Single-prescription share: exact resource match only. Without a
  // resourceId (category-level check) a narrow share never widens.
  return purpose === 'PRESCRIPTION_SHARE' && !!grantee?.resourceId &&
    scope === prescriptionShareScope(grantee.resourceId)
}

/** Pure evaluation over already-fetched rows (unit-testable, DB-free). */
export function evaluateConsent(
  rows: ConsentRow[],
  purpose: ConsentPurpose,
  grantee?: GranteeRef,
  now: Date = new Date(),
): ConsentDecision {
  let sawRevoked = false
  let sawExpired = false
  let sawScopeMismatch = false

  for (const row of rows) {
    // Fixed-grantee purposes (AI_PROCESSING, MARKETING) are bound to the
    // exact platform grantee id (the grant route forces it): a row naming
    // any other grantee id never matches, and a caller-supplied grantee
    // must be that same bound grantee. Share purposes honour a supplied
    // grantee exactly (type AND id — doctor A's consent never opens
    // doctor B); omitting the grantee is an explicit purpose-level check.
    const bound = PURPOSE_BOUND_GRANTEE[purpose]
    const granteeMatches = bound
      ? row.granteeType === bound.type &&
        row.granteeId === bound.id &&
        (!grantee || (grantee.type === bound.type && grantee.id === bound.id))
      : !grantee || (!!grantee.id && row.granteeType === grantee.type && row.granteeId === grantee.id)
    if (!granteeMatches) continue
    if (!scopeMatchesPurpose(row.scope, purpose, grantee)) { sawScopeMismatch = true; continue }
    if (row.status === 'REVOKED' || row.revokedAt) { sawRevoked = true; continue }
    if (row.status !== 'ACTIVE') { sawExpired = true; continue }
    if (row.expiresAt && new Date(row.expiresAt).getTime() <= now.getTime()) {
      sawExpired = true; continue
    }
    return { allowed: true, reason: 'CONSENT_GRANTED', consentId: row.id }
  }
  if (sawRevoked) return { allowed: false, reason: 'CONSENT_REVOKED' }
  if (sawExpired) return { allowed: false, reason: 'CONSENT_EXPIRED' }
  if (sawScopeMismatch) return { allowed: false, reason: 'CONSENT_SCOPE_MISMATCH' }
  return { allowed: false, reason: 'CONSENT_MISSING' }
}

/**
 * Server-side consent check. Fresh DB read every call (no cache, so
 * revocation propagates immediately). Fail-closed: any DB error denies.
 */
export async function checkConsent(
  patientId: string,
  purpose: ConsentPurpose,
  grantee?: GranteeRef,
): Promise<ConsentDecision> {
  if (!patientId) return { allowed: false, reason: 'CONSENT_MISSING' }
  try {
    const { db } = await import('@/lib/db')
    const rows = await db.consent.findMany({ where: { patientId } })
    return evaluateConsent(rows as ConsentRow[], purpose, grantee)
  } catch {
    return { allowed: false, reason: 'CONSENT_CHECK_FAILED' }
  }
}

/** Marketing gate: promotional notifications only; care/transactional exempt. */
export async function canSendMarketing(patientId: string): Promise<boolean> {
  return (await checkConsent(patientId, 'MARKETING')).allowed
}

export async function recordConsentEvent(
  consentId: string,
  action: 'GRANTED' | 'REVOKED' | 'EXPIRED',
  actorId: string,
  ipAddress?: string | null,
): Promise<void> {
  const { db } = await import('@/lib/db')
  await db.consentEvent.create({
    data: { consentId, action, actorId, ipAddress: ipAddress ?? null },
  })
}

/**
 * Rows a purpose revoke may touch (pure, unit-testable). Fail-closed,
 * never over-revoke:
 *  - Bound purposes (AI_PROCESSING / MARKETING) only ever touch the exact
 *    bound platform grantee; naming a different grantee revokes nothing.
 *  - Share purposes with a named `grantee` revoke ONLY that grantee's
 *    rows (type AND id; plus only that resource's narrow share when
 *    grantee.resourceId is given) — revoking doctor A leaves B untouched.
 *  - Share purposes without a grantee revoke the whole purpose; that is
 *    the patient's own privacy-toggle/erasure action and must be an
 *    explicit caller choice, never a per-grantee revoke side effect.
 * Category scopes plus narrow single-resource shares (PRESCRIPTION_SHARE:<id>)
 * for the purpose are included within those bounds.
 */
export function revokePurposeFilter<T extends ConsentRow>(
  rows: T[],
  purpose: ConsentPurpose,
  grantee?: GranteeRef,
): T[] {
  const bound = PURPOSE_BOUND_GRANTEE[purpose]
  if (bound && grantee && (grantee.type !== bound.type || grantee.id !== bound.id)) return []
  return rows.filter((r) => {
    if (r.status !== 'ACTIVE') return false
    // A resource-scoped revoke touches ONLY that narrow share — the
    // grantee's broader category consent stays in force.
    const scopeOk = grantee?.resourceId
      ? purpose === 'PRESCRIPTION_SHARE' && r.scope === prescriptionShareScope(grantee.resourceId)
      : PURPOSE_SCOPES[purpose].includes(r.scope) ||
        (purpose === 'PRESCRIPTION_SHARE' && r.scope.startsWith('PRESCRIPTION_SHARE:'))
    if (!scopeOk) return false
    if (bound) return r.granteeType === bound.type && r.granteeId === bound.id
    if (grantee) return !!grantee.id && r.granteeType === grantee.type && r.granteeId === grantee.id
    return true
  })
}

/**
 * Revoke active consents for a patient+purpose, optionally scoped to one
 * grantee (see revokePurposeFilter). Writes ConsentEvent + AuditLog per row.
 */
export async function revokePurpose(
  patientId: string,
  purpose: ConsentPurpose,
  actor: { userId: string; role: string },
  ipAddress?: string | null,
  grantee?: GranteeRef,
): Promise<number> {
  const { db } = await import('@/lib/db')
  const bound = PURPOSE_BOUND_GRANTEE[purpose]
  const fetched = await db.consent.findMany({
    where: {
      patientId, status: 'ACTIVE',
      // DB prefilter only; revokePurposeFilter below is authoritative.
      ...(bound
        ? { granteeType: bound.type, granteeId: bound.id }
        : grantee
          ? { granteeType: grantee.type, granteeId: grantee.id }
          : {}),
    },
  })
  const rows = revokePurposeFilter(fetched as ConsentRow[], purpose, grantee)
  for (const row of rows) {
    await db.consent.update({
      where: { id: row.id },
      data: { status: 'REVOKED', revokedAt: new Date() },
    })
    await recordConsentEvent(row.id, 'REVOKED', actor.userId, ipAddress)
    await db.auditLog.create({
      data: {
        actorId: actor.userId, actorRole: actor.role, action: 'CONSENT_REVOKED',
        resourceType: 'Consent', resourceId: row.id,
        metadata: JSON.stringify({ purpose, scope: row.scope, granteeType: row.granteeType, granteeId: row.granteeId, ...legalNoticeStamp() }),
        ipAddress: ipAddress ?? null,
      },
    })
  }
  return rows.length
}
