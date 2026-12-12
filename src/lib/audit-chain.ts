// Audit-log hash chaining (180-day Partition D) — tamper evidence.
//
// Each AuditLog row gets:
//   prevHash = hash of the previous row (or GENESIS_HASH for the first)
//   hash     = sha256(prevHash + canonical(row fields))
// Editing, deleting or reordering any historical row breaks every
// subsequent hash, which verifyChain() detects. This is tamper
// EVIDENCE, not tamper proofing: an attacker with DB write access can
// recompute the whole chain. Real protection = WORM/object-lock export
// of periodic chain heads (see docs/SECURITY_CONTROLS.md) + least-
// privilege DB roles (app role: INSERT/SELECT on AuditLog only).
//
// INTEGRATOR TOUCHPOINT (not wired by this partition — audit writers are
// ~50 scattered `db.auditLog.create` call sites, shared with other
// partitions): introduce one writer, e.g. src/lib/audit.ts
// `writeAudit(entry)` that, inside a transaction holding
// `pg_advisory_xact_lock(<constant>)` (serializes chain appends; without
// it two concurrent writers read the same prevHash and fork the chain),
// reads the latest row's hash, computes computeAuditHash(), inserts.
// Then migrate call sites mechanically. Proposed columns + backfill in
// parts/D/schema-proposal.txt and notes.md. This lib is pure.

import crypto from 'crypto'

export const GENESIS_HASH = '0'.repeat(64)

export interface AuditChainFields {
  actorId?: string | null
  actorRole?: string | null
  action: string
  resourceType?: string | null
  resourceId?: string | null
  metadata?: string | null
  ipAddress?: string | null
  /** ISO string. Must be the exact stored createdAt, set by the writer
   *  (not DB default) so the hash is reproducible at verify time. */
  createdAt: string
}

export interface ChainedAuditRow extends AuditChainFields {
  id: string
  prevHash: string | null
  hash: string | null
}

/** Deterministic serialization: fixed field order, nulls explicit. */
export function canonicalAuditPayload(fields: AuditChainFields): string {
  return JSON.stringify([
    fields.actorId ?? null,
    fields.actorRole ?? null,
    fields.action,
    fields.resourceType ?? null,
    fields.resourceId ?? null,
    fields.metadata ?? null,
    fields.ipAddress ?? null,
    fields.createdAt,
  ])
}

export function computeAuditHash(prevHash: string, fields: AuditChainFields): string {
  return crypto
    .createHash('sha256')
    .update(prevHash)
    .update('\n')
    .update(canonicalAuditPayload(fields))
    .digest('hex')
}

export interface ChainVerification {
  ok: boolean
  checked: number
  /** Index (in the supplied order) of the first broken row, if any. */
  firstBadIndex: number | null
  firstBadId: string | null
  reason: 'ok' | 'hash_mismatch' | 'prev_hash_mismatch' | 'missing_hash'
  /** Hash of the last verified row — anchor this externally (WORM). */
  headHash: string
}

/**
 * Verify rows in chain order (createdAt asc, id asc as tiebreak — the
 * writer's advisory lock makes insertion order total; verify must use
 * the same order the writer appended in, ideally a monotonic seq column
 * from the schema proposal).
 * `startPrevHash` allows verifying a window anchored at a known head.
 * Legacy rows with null hash (pre-migration, before backfill) fail as
 * 'missing_hash' unless allowLegacyPrefix skips a leading run of them —
 * after backfill there should be none.
 */
export function verifyChain(
  rows: ChainedAuditRow[],
  opts: { startPrevHash?: string; allowLegacyPrefix?: boolean } = {},
): ChainVerification {
  let prev = opts.startPrevHash ?? GENESIS_HASH
  let checked = 0
  let inLegacyPrefix = Boolean(opts.allowLegacyPrefix)
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!row.hash || !row.prevHash) {
      if (inLegacyPrefix) continue
      return { ok: false, checked, firstBadIndex: i, firstBadId: row.id, reason: 'missing_hash', headHash: prev }
    }
    inLegacyPrefix = false
    if (row.prevHash !== prev) {
      return { ok: false, checked, firstBadIndex: i, firstBadId: row.id, reason: 'prev_hash_mismatch', headHash: prev }
    }
    const expected = computeAuditHash(prev, row)
    const a = Buffer.from(expected)
    const b = Buffer.from(row.hash)
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, checked, firstBadIndex: i, firstBadId: row.id, reason: 'hash_mismatch', headHash: prev }
    }
    prev = row.hash
    checked++
  }
  return { ok: true, checked, firstBadIndex: null, firstBadId: null, reason: 'ok', headHash: prev }
}
