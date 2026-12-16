// Storage purge worker (privacy residual, report item 14/24 wave).
//
// Erasure (src/lib/data-rights.ts) scrubs DB references inside its
// transaction, but private-storage OBJECTS (prescription / lab /
// insurance files, delivery proof photos) cannot be deleted from inside
// that transaction. Erasure now enqueues one DomainEvent outbox row per
// object IN THE SAME TRANSACTION (eventType STORAGE_PURGE_REQUESTED,
// processedAt = null), so a committed erasure can never lose track of
// an object, and storagePurgePending is a real queue depth that drains
// to zero — not a count that evaporates.
//
// This worker drains the queue: claim-by-CAS on the payload, delete via
// the storage abstraction (idempotent), mark processed + scrub the key
// from the payload, audit every outcome (key hash only — object keys
// can embed user ids). Failures stay queued with exponential backoff;
// after MAX_ATTEMPTS the row is DEAD: still unprocessed and counted in
// pending (visible), just no longer retried automatically.
//
// No new model/migration: DomainEvent (processedAt) + AuditLog already
// exist. Payload JSON: {bucket, key, kind, status, attempts,
// nextAttemptAt, lastError, keyHash}.

import { createHash } from 'crypto'

export const STORAGE_PURGE_EVENT = 'STORAGE_PURGE_REQUESTED'
export const STORAGE_PURGE_MAX_ATTEMPTS = 8
const BASE_BACKOFF_MS = 60_000
const MAX_BACKOFF_MS = 24 * 3600_000

export type StoragePurgeKind =
  | 'prescription'
  | 'prescription-document'
  | 'lab-report'
  | 'lab-report-version'
  | 'insurance-document'
  | 'delivery-proof'
  | 'legacy-unresolved'

export interface StoragePurgeTarget {
  bucket: string | null
  key: string | null
  kind: StoragePurgeKind
  /** Original reference when it could not be resolved to bucket+key. */
  unresolvedRef?: string
}

export interface StoragePurgePayload {
  bucket: string | null
  key: string | null
  kind: string
  status: 'PENDING' | 'DEAD' | 'DONE'
  attempts: number
  nextAttemptAt: string | null
  lastError: string | null
  keyHash: string
  unresolvedRef?: string
}

export function purgeKeyHash(bucket: string | null, key: string | null): string {
  return createHash('sha256').update(`${bucket ?? ''}/${key ?? ''}`).digest('hex').slice(0, 16)
}

/** Exponential backoff: 1m, 2m, 4m … capped at 24h. attempt is 1-based. */
export function purgeBackoffMs(attempt: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** Math.max(0, attempt - 1), MAX_BACKOFF_MS)
}

/**
 * Resolve a stored reference to bucket+key. Handles private://bucket/key,
 * Supabase public/sign URLs (.../storage/v1/object/(public|sign)/bucket/key),
 * and plain object keys (with the caller's default bucket). Anything else
 * (legacy external URL) is unresolved — queued visibly as DEAD-on-arrival
 * work for ops, never silently dropped.
 */
export function parseStorageRef(
  ref: string | null | undefined,
  defaultBucket: string,
  kind: StoragePurgeKind,
): StoragePurgeTarget | null {
  const v = ref?.trim()
  if (!v) return null
  const priv = v.match(/^private:\/\/([^/]+)\/(.+)$/)
  if (priv) return { bucket: priv[1], key: decodeURIComponent(priv[2]), kind }
  const supa = v.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/)
  if (supa) return { bucket: supa[1], key: decodeURIComponent(supa[2]), kind }
  if (/^https?:\/\//i.test(v)) {
    return { bucket: null, key: null, kind: 'legacy-unresolved', unresolvedRef: v.slice(0, 500) }
  }
  return { bucket: defaultBucket, key: v, kind }
}

export function dedupeTargets(targets: StoragePurgeTarget[]): StoragePurgeTarget[] {
  const seen = new Set<string>()
  const out: StoragePurgeTarget[] = []
  for (const t of targets) {
    const id = t.bucket && t.key ? `${t.bucket}/${t.key}` : `unresolved:${t.unresolvedRef ?? ''}`
    if (seen.has(id)) continue
    seen.add(id)
    out.push(t)
  }
  return out
}

function payloadFor(t: StoragePurgeTarget): StoragePurgePayload {
  return {
    bucket: t.bucket,
    key: t.key,
    kind: t.kind,
    status: 'PENDING',
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    keyHash: purgeKeyHash(t.bucket, t.key ?? t.unresolvedRef ?? null),
    ...(t.unresolvedRef ? { unresolvedRef: t.unresolvedRef } : {}),
  }
}

/**
 * Enqueue purge rows. Call with the erasure transaction client so the
 * queue commits atomically with the DB scrub. Returns rows queued.
 */
export async function enqueueStoragePurges(
  tx: any,
  targets: StoragePurgeTarget[],
  actorId: string,
): Promise<number> {
  const unique = dedupeTargets(targets)
  for (const t of unique) {
    const payload = payloadFor(t)
    await tx.domainEvent.create({
      data: {
        eventType: STORAGE_PURGE_EVENT,
        aggregateType: 'StorageObject',
        aggregateId: payload.keyHash,
        payload: JSON.stringify(payload),
        actorId,
      },
    })
  }
  return unique.length
}

/** Queue depth still owed (PENDING + DEAD, i.e. processedAt null). */
export async function countStoragePurgePending(db: any): Promise<number> {
  return db.domainEvent.count({
    where: { eventType: STORAGE_PURGE_EVENT, processedAt: null },
  })
}

export interface StoragePurgeRunResult {
  scanned: number
  succeeded: number
  failed: number
  dead: number
  skippedNotDue: number
  /** Remaining queue depth after this run (drains to 0 on success). */
  pending: number
}

export type DeleteObjectFn = (bucket: string, key: string) => Promise<void>

/**
 * Drain due purge rows. deleteObject is injectable for tests; the cron
 * route passes deletePrivateObject from src/lib/storage.ts.
 */
export async function runStoragePurgeWorker(
  db: any,
  opts: { deleteObject: DeleteObjectFn; now?: Date; limit?: number },
): Promise<StoragePurgeRunResult> {
  const now = opts.now ?? new Date()
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500)
  const rows = await db.domainEvent.findMany({
    where: { eventType: STORAGE_PURGE_EVENT, processedAt: null },
    orderBy: { createdAt: 'asc' },
    take: limit,
  })
  const result: StoragePurgeRunResult = {
    scanned: rows.length, succeeded: 0, failed: 0, dead: 0, skippedNotDue: 0, pending: 0,
  }

  for (const row of rows) {
    let payload: StoragePurgePayload
    try {
      payload = JSON.parse(row.payload)
    } catch {
      payload = {
        bucket: null, key: null, kind: 'legacy-unresolved', status: 'PENDING',
        attempts: 0, nextAttemptAt: null, lastError: 'unparseable payload',
        keyHash: row.aggregateId,
      }
    }
    if (payload.status === 'DEAD') { result.dead++; continue }
    if (payload.nextAttemptAt && new Date(payload.nextAttemptAt) > now) {
      result.skippedNotDue++
      continue
    }

    const attempt = (payload.attempts ?? 0) + 1
    // Claim by CAS on the exact payload: a concurrent worker that
    // already claimed/finished this row makes our update match 0 rows.
    const claimedPayload: StoragePurgePayload = {
      ...payload, attempts: attempt,
      nextAttemptAt: new Date(now.getTime() + purgeBackoffMs(attempt)).toISOString(),
    }
    const claim = await db.domainEvent.updateMany({
      where: { id: row.id, processedAt: null, payload: row.payload },
      data: { payload: JSON.stringify(claimedPayload) },
    })
    if (claim.count !== 1) continue

    try {
      if (!payload.bucket || !payload.key) {
        throw new Error(
          `Unresolved legacy storage reference cannot be auto-purged (kind=${payload.kind}); manual ops deletion required`,
        )
      }
      await opts.deleteObject(payload.bucket, payload.key)
      // Done: mark processed and scrub the key from the retained payload.
      const donePayload: StoragePurgePayload = {
        ...claimedPayload, status: 'DONE', key: null, nextAttemptAt: null, lastError: null,
      }
      delete donePayload.unresolvedRef
      await db.domainEvent.updateMany({
        where: { id: row.id, processedAt: null },
        data: { payload: JSON.stringify(donePayload), processedAt: now },
      })
      await db.auditLog.create({
        data: {
          actorId: null, actorRole: 'SYSTEM', action: 'STORAGE_PURGE_SUCCEEDED',
          resourceType: 'StorageObject', resourceId: payload.keyHash,
          metadata: JSON.stringify({ kind: payload.kind, bucket: payload.bucket, attempts: attempt }),
        },
      })
      result.succeeded++
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 500)
      const dead = attempt >= STORAGE_PURGE_MAX_ATTEMPTS || !payload.bucket || !payload.key
      const failedPayload: StoragePurgePayload = {
        ...claimedPayload,
        status: dead ? 'DEAD' : 'PENDING',
        lastError: message,
        nextAttemptAt: dead ? null : claimedPayload.nextAttemptAt,
      }
      await db.domainEvent.updateMany({
        where: { id: row.id, processedAt: null },
        data: { payload: JSON.stringify(failedPayload) },
      })
      await db.auditLog.create({
        data: {
          actorId: null, actorRole: 'SYSTEM',
          action: dead ? 'STORAGE_PURGE_DEAD' : 'STORAGE_PURGE_FAILED',
          resourceType: 'StorageObject', resourceId: payload.keyHash,
          metadata: JSON.stringify({ kind: payload.kind, bucket: payload.bucket, attempts: attempt, error: message }),
        },
      })
      result.failed++
      if (dead) result.dead++
    }
  }

  result.pending = await countStoragePurgePending(db)
  return result
}
