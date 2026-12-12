// Chained audit writer (180d). All db.auditLog.create call sites are
// intercepted by the Prisma extension in db.ts and routed through
// chainAuditCreate(), so every new row carries prevHash/hash
// (src/lib/audit-chain.ts). Appends are serialized in-process; in a
// multi-instance deploy also take the Postgres advisory lock inside
// writeAudit's transaction path — the extension path relies on the
// seq identity + verifyChain detection if two instances race (documented
// in docs/SECURITY_CONTROLS.md; WORM anchoring is the real protection).

import { computeAuditHash, GENESIS_HASH } from './audit-chain'

let tail: Promise<unknown> = Promise.resolve()

export function withAuditLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn)
  tail = run.catch(() => undefined)
  return run
}

export interface AuditEntry {
  actorId?: string | null
  actorRole?: string | null
  action: string
  resourceType?: string | null
  resourceId?: string | null
  metadata?: string | null
  ipAddress?: string | null
}

/** Build the chained row data given the previous hash. Pure/testable. */
export function chainedAuditData(entry: AuditEntry, prevHash: string, createdAt = new Date()) {
  const fields = { ...entry, createdAt: createdAt.toISOString() }
  return {
    ...entry,
    createdAt,
    prevHash,
    hash: computeAuditHash(prevHash, fields),
  }
}

export { GENESIS_HASH }
