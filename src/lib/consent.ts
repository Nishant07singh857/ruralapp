// DPDP Act 2023 consent enforcement (90-day partition D).
//
// Consent rows live in the existing Consent table (patientId, granteeId,
// granteeType, scope, status, expiresAt, revokedAt). Purposes map to scopes:
//   PRESCRIPTION_SHARE  -> PRESCRIPTIONS | HEALTH_RECORDS | ALL (grantee must match)
//   LAB_SHARE           -> LAB_REPORTS   | HEALTH_RECORDS | ALL (grantee must match)
//   HEALTH_RECORDS_SHARE-> HEALTH_RECORDS | ALL                 (grantee must match)
//   AI_PROCESSING       -> AI_PROCESSING only, granteeType AI_PROVIDER
//                          (a blanket ALL health-records consent does NOT imply
//                          consent to send PHI to an AI provider)
//   MARKETING           -> MARKETING only, granteeType PLATFORM
//                          (transactional care messages are not marketing and
//                          do not need this; promotional ones do)
//
// Revocation propagation: checkConsent reads the DB on EVERY call. There is
// deliberately no cache — a revoked/expired consent stops working on the next
// request. Grant/revoke write ConsentEvent + AuditLog rows.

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

const PURPOSE_GRANTEE_TYPE: Partial<Record<ConsentPurpose, string>> = {
  AI_PROCESSING: 'AI_PROVIDER',
  MARKETING: 'PLATFORM',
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

export interface GranteeRef { type: string; id: string }

/** Pure evaluation over already-fetched rows (unit-testable, DB-free). */
export function evaluateConsent(
  rows: ConsentRow[],
  purpose: ConsentPurpose,
  grantee?: GranteeRef,
  now: Date = new Date(),
): ConsentDecision {
  const scopes = PURPOSE_SCOPES[purpose]
  const fixedType = PURPOSE_GRANTEE_TYPE[purpose]
  let sawRevoked = false
  let sawExpired = false
  let sawScopeMismatch = false

  for (const row of rows) {
    const granteeMatches = fixedType
      ? row.granteeType === fixedType
      : !grantee || (row.granteeType === grantee.type && row.granteeId === grantee.id)
    if (!granteeMatches) continue
    if (!scopes.includes(row.scope)) { sawScopeMismatch = true; continue }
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
 * Revoke every active consent for a patient+purpose (used by the privacy UI
 * toggles and erasure). Writes ConsentEvent + AuditLog per row.
 */
export async function revokePurpose(
  patientId: string,
  purpose: ConsentPurpose,
  actor: { userId: string; role: string },
  ipAddress?: string | null,
): Promise<number> {
  const { db } = await import('@/lib/db')
  const scopes = PURPOSE_SCOPES[purpose]
  const fixedType = PURPOSE_GRANTEE_TYPE[purpose]
  const rows = await db.consent.findMany({
    where: {
      patientId, status: 'ACTIVE', scope: { in: scopes },
      ...(fixedType ? { granteeType: fixedType } : {}),
    },
  })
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
        metadata: JSON.stringify({ purpose, scope: row.scope, granteeType: row.granteeType, granteeId: row.granteeId }),
        ipAddress: ipAddress ?? null,
      },
    })
  }
  return rows.length
}
