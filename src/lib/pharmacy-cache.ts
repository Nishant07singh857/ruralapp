// Pharmacy public-dashboard cache invalidation (AI KAIN audit item 47).
//
// GET /api/v1/pharmacies/[id] caches { pharmacy, inventory, summary }
// in Redis for 1 hour. Pharmacy profile PUT invalidated it, but stock
// changes (inventory create/update/import, order decrement, hold
// release) did not — patients saw up to 1h-old stock. The fix lives
// here + in the Prisma extension in src/lib/db.ts, which intercepts
// every inventory/pharmacy mutation (all routes, present and future)
// and invalidates the affected pharmacy's dashboard keys. No route
// has to remember to do it.
//
// Belt-and-braces: getOrSetCache caps this key family's TTL at
// PHARMACY_DASHBOARD_MAX_TTL_SECONDS, so even a missed invalidation
// (e.g. a mutation inside a transaction that re-caches pre-commit
// data) self-heals in minutes, not an hour.

import { invalidateCache } from './redis'

// Key prefix + TTL cap live in redis.ts (getOrSetCache applies the
// cap there; this module imports redis, so the constants cannot live
// here without a cycle). Re-exported for callers/tests.
export {
  PHARMACY_DASHBOARD_KEY_PREFIX,
  PHARMACY_DASHBOARD_MAX_TTL_SECONDS,
  cappedCacheTtlSeconds,
  isPharmacyDashboardKey,
} from './redis'

/** All key versions ever written for one pharmacy (v3 current). */
export function pharmacyDashboardCacheKeys(pharmacyId: string): string[] {
  return [
    `pharmacy_dashboard_v3_${pharmacyId}`,
    `pharmacy_dashboard_v2_${pharmacyId}`,
    `pharmacy_dashboard_${pharmacyId}`,
  ]
}

/**
 * Invalidate one pharmacy's dashboard cache. Fail-open (invalidateCache
 * already swallows Redis errors): a cache hiccup must never fail a
 * stock write. A second, delayed invalidation covers the transaction
 * race — a mutation inside $transaction invalidates before commit, and
 * a concurrent GET could re-cache pre-commit data in between; the
 * delayed pass (after any sane commit) removes that copy too.
 */
export async function invalidatePharmacyDashboard(pharmacyId: string): Promise<void> {
  if (!pharmacyId) return
  await Promise.all(pharmacyDashboardCacheKeys(pharmacyId).map((k) => invalidateCache(k)))
  const timer = setTimeout(() => {
    void Promise.all(pharmacyDashboardCacheKeys(pharmacyId).map((k) => invalidateCache(k)))
  }, 2_000)
  // Never keep a serverless/CLI process alive just for this.
  if (typeof timer === 'object' && 'unref' in timer) timer.unref()
}

type AnyRecord = Record<string, unknown>

function asRecord(v: unknown): AnyRecord | null {
  return v !== null && typeof v === 'object' ? (v as AnyRecord) : null
}

function pharmacyIdFrom(v: unknown): string | null {
  const r = asRecord(v)
  const id = r?.pharmacyId
  return typeof id === 'string' && id ? id : null
}

/**
 * Best-effort pharmacyId extraction from a Prisma mutation's args and
 * result. Covers: create/upsert data.pharmacyId, result.pharmacyId
 * (update/create with default select or include), where.pharmacyId,
 * and createMany data arrays. Returns [] when the mutation only
 * carries an inventory id (caller may look it up) or is a bulk
 * updateMany/deleteMany with a non-pharmacy filter.
 */
export function extractPharmacyIds(args: unknown, result: unknown): string[] {
  const ids = new Set<string>()
  const fromResult = pharmacyIdFrom(result)
  if (fromResult) ids.add(fromResult)

  const a = asRecord(args)
  if (a) {
    for (const key of ['data', 'create', 'update', 'where'] as const) {
      const v = a[key]
      if (Array.isArray(v)) {
        for (const row of v) {
          const id = pharmacyIdFrom(row)
          if (id) ids.add(id)
        }
      } else {
        const id = pharmacyIdFrom(v)
        if (id) ids.add(id)
      }
    }
  }
  return [...ids]
}

/** Inventory id carried by a mutation's where clause, if any. */
export function extractInventoryId(args: unknown): string | null {
  const where = asRecord(asRecord(args)?.where)
  const id = where?.id
  return typeof id === 'string' && id ? id : null
}
