import Redis from 'ioredis'
import { log } from '@/lib/logger'

// Redis is OPTIONAL infrastructure, env-gated by REDIS_URL:
//   * Unset  -> `redis` is null; callers fall back (DB fetch / in-memory
//     rate limiting). Correct for single-instance dev, NOT for
//     multi-instance production (rate limits + cache would be per-process).
//   * Set    -> one shared client. `enableOfflineQueue: false` +
//     `maxRetriesPerRequest: 1` + no retryStrategy mean a dead Redis
//     fails each command fast instead of queueing requests behind it;
//     callers decide per-feature whether that failure is fail-open
//     (cache) or fail-closed (auth rate limits, see rate-limit.ts).
// The URL itself is a secret (may embed a password): never log it.

const REDIS_URL = process.env.REDIS_URL

export const redisConfigured = Boolean(REDIS_URL)

let warnedUnconfigured = false
/** One-time warning so a multi-instance deploy without Redis is visible in logs, not silent. */
export function warnRedisUnconfigured(context: string): void {
  if (redisConfigured || warnedUnconfigured) return
  warnedUnconfigured = true
  log.warn({
    msg: `[redis] REDIS_URL is not set — ${context} is using the in-memory/single-instance fallback. Set REDIS_URL before running more than one app instance.`,
  })
}

export const redis: Redis | null = REDIS_URL
  ? new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      retryStrategy: () => null, // fail fast; platform restarts/redeploys reconnect
    })
  : null

if (redis) {
  // ioredis emits 'error' on connection failure; without a listener the
  // process can crash. Log the message only (never the URL/credentials).
  redis.on('error', (err: Error) => {
    log.error({ msg: `[redis] connection error: ${err.message}` })
  })
}

/** Bounded health probe for /health-style checks. Never throws. */
export async function pingRedis(timeoutMs = 1_000): Promise<'unconfigured' | 'ok' | 'error'> {
  if (!redis) return 'unconfigured'
  try {
    const pong = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('redis ping timeout')), timeoutMs)
      ),
    ])
    return pong === 'PONG' ? 'ok' : 'error'
  } catch {
    return 'error'
  }
}

// Pharmacy public-dashboard cache (audit item 47): the payload embeds
// live inventory, so its TTL is capped no matter what the caller asks
// for — stock mutations invalidate immediately via the Prisma
// extension in db.ts (see pharmacy-cache.ts), and this cap bounds the
// damage of any missed invalidation to minutes instead of 1 hour.
export const PHARMACY_DASHBOARD_KEY_PREFIX = 'pharmacy_dashboard_'
export const PHARMACY_DASHBOARD_MAX_TTL_SECONDS = 300

export function isPharmacyDashboardKey(key: string): boolean {
  return key.startsWith(PHARMACY_DASHBOARD_KEY_PREFIX)
}

/** Effective TTL: pharmacy-dashboard entries never live past the cap. */
export function cappedCacheTtlSeconds(key: string, ttlSeconds: number): number {
  return isPharmacyDashboardKey(key)
    ? Math.min(ttlSeconds, PHARMACY_DASHBOARD_MAX_TTL_SECONDS)
    : ttlSeconds
}

/**
 * Helper to GET data from Redis, or fetch from DB and SET if missing.
 * Cache is fail-OPEN by design: any Redis error serves fresh DB data.
 */
export async function getOrSetCache<T>(
  key: string,
  fetchFn: () => Promise<T>,
  ttlSeconds: number = 3600 // 1 hour default TTL
): Promise<T> {
  if (!redis) return fetchFn() // Safe fallback if Redis is down/missing

  try {
    const cached = await redis.get(key)
    if (cached) {
      return JSON.parse(cached) as T
    }

    // Not in cache, fetch from DB
    const freshData = await fetchFn()
    if (freshData) {
      // Background async set, don't block request
      redis.set(key, JSON.stringify(freshData), 'EX', cappedCacheTtlSeconds(key, ttlSeconds)).catch(() => {})
    }
    return freshData
  } catch {
    return fetchFn()
  }
}

/**
 * Helper to aggressively invalidate a specific cache key.
 * This is "Tareeqa A" (Event-Trigger Invalidation).
 */
export async function invalidateCache(key: string): Promise<void> {
  if (!redis) return

  try {
    await redis.del(key)
  } catch {
    // Fail-open: a stale cache entry expires by TTL; never fail the write.
  }
}
