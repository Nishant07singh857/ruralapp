// Rate limiting for Next.js Route Handlers — Redis-backed when configured,
// in-memory otherwise (180-day partition E).
//
// Backends:
//   * REDIS_URL set   -> `rateLimitAsync` uses an atomic Lua INCR+PEXPIRE
//     fixed-window counter in Redis, shared across app instances. This is
//     the only correct backend for multi-instance production.
//   * REDIS_URL unset -> in-memory Map (single-process). A one-time warning
//     is logged. Correct for dev / one instance; per-process in a fleet,
//     so effective limits multiply by instance count.
//
// Failure policy (env-gated, fail-closed where it matters):
//   * `failClosed: true` (auth/OTP endpoints): if Redis is configured but
//     unreachable, DENY rather than silently dropping the limit — an
//     attacker must not be able to disable login throttling by DoS-ing
//     Redis. If Redis is simply unconfigured, the in-memory limiter still
//     applies (single-instance deploys keep working) UNLESS
//     RATE_LIMIT_REQUIRE_REDIS=1, which makes unconfigured = deny. Set
//     that in any multi-instance production deployment.
//   * Default (fail-open to memory): Redis errors fall back to the
//     in-memory limiter for that request, with a warning.
//
// `rateLimit()` (sync, legacy) is in-memory only and kept for existing
// callers. New/updated callers should use `rateLimitAsync()` — see
// ~/workspace/ruralapp-180d-parts/E/notes.md for the withRateLimit wiring
// patch the integrator applies (that file is outside this partition).

import { redis, redisConfigured, warnRedisUnconfigured } from './redis'

interface Bucket {
  count: number
  resetAt: number // epoch ms
}

const store = new Map<string, Bucket>()
let lastCleanup = 0
const CLEANUP_INTERVAL_MS = 60 * 1000 // cleanup every 60s

function maybeCleanup(now: number) {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return
  lastCleanup = now
  for (const [k, v] of store.entries()) {
    if (v.resetAt <= now) store.delete(k)
  }
}

export interface RateLimitDecision {
  allowed: boolean
  /** Requests left in the window after this one (0 when denied). */
  remaining: number
  resetInSec: number
  backend: 'redis' | 'memory' | 'denied-unavailable'
}

/** Pure fixed-window decision from a post-increment count. Unit-tested. */
export function decideFromCount(
  count: number,
  limit: number,
  ttlMs: number,
  backend: RateLimitDecision['backend']
): RateLimitDecision {
  const allowed = count <= limit
  return {
    allowed,
    remaining: allowed ? Math.max(0, limit - count) : 0,
    resetInSec: Math.max(0, Math.ceil(ttlMs / 1000)),
    backend,
  }
}

/** In-memory fixed window. `now` injectable for tests. */
export function memoryRateLimit(
  key: string,
  limit: number,
  windowSec: number,
  now: number = Date.now()
): RateLimitDecision {
  maybeCleanup(now)
  const bucket = store.get(key)
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowSec * 1000 })
    return decideFromCount(1, limit, windowSec * 1000, 'memory')
  }
  bucket.count += 1
  return decideFromCount(bucket.count, limit, bucket.resetAt - now, 'memory')
}

/**
 * Legacy sync API: in-memory only.
 * Returns true if the request is allowed, false if the limit is exceeded.
 */
export function rateLimit(key: string, limit: number, windowSec: number): boolean {
  return memoryRateLimit(key, limit, windowSec).allowed
}

// Atomic fixed window: INCR, set expiry on first hit, return {count, pttl}.
// One round trip, no race between INCR and EXPIRE across instances.
export const RATE_LIMIT_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`

/** Minimal client surface so tests can inject a fake (no real Redis needed). */
export interface RateLimitRedisClient {
  eval(script: string, numKeys: number, key: string, windowMs: string): Promise<unknown>
}

export interface RateLimitAsyncOptions {
  /** Deny when Redis is configured-but-unreachable (auth/OTP). See header. */
  failClosed?: boolean
  /** Test seam; defaults to the shared client from lib/redis. */
  client?: RateLimitRedisClient | null
  /** Test seam; defaults to RATE_LIMIT_REQUIRE_REDIS=1. */
  requireRedis?: boolean
  now?: number
}

function requireRedisFromEnv(): boolean {
  return process.env.RATE_LIMIT_REQUIRE_REDIS === '1'
}

export async function rateLimitAsync(
  key: string,
  limit: number,
  windowSec: number,
  opts: RateLimitAsyncOptions = {}
): Promise<RateLimitDecision> {
  const client = opts.client !== undefined ? opts.client : redis
  const requireRedis = opts.requireRedis ?? requireRedisFromEnv()
  const now = opts.now ?? Date.now()

  if (!client) {
    if (requireRedis) {
      console.error(
        '[rate-limit] RATE_LIMIT_REQUIRE_REDIS=1 but REDIS_URL is unset — denying (fail closed).'
      )
      return { allowed: false, remaining: 0, resetInSec: windowSec, backend: 'denied-unavailable' }
    }
    warnRedisUnconfigured('rate limiting')
    return memoryRateLimit(key, limit, windowSec, now)
  }

  try {
    const raw = (await client.eval(
      RATE_LIMIT_LUA,
      1,
      `rl:${key}`,
      String(windowSec * 1000)
    )) as [number, number]
    const count = Number(raw?.[0])
    const ttlMs = Number(raw?.[1])
    if (!Number.isFinite(count) || !Number.isFinite(ttlMs)) {
      throw new Error('unexpected redis rate-limit reply')
    }
    return decideFromCount(count, limit, ttlMs, 'redis')
  } catch (err) {
    if (opts.failClosed || requireRedis) {
      console.error(
        `[rate-limit] Redis unavailable and failClosed is on — denying "${key.split(':')[0]}" (fail closed): ${
          err instanceof Error ? err.message : 'unknown error'
        }`
      )
      return { allowed: false, remaining: 0, resetInSec: windowSec, backend: 'denied-unavailable' }
    }
    console.warn(
      `[rate-limit] Redis unavailable, falling back to in-memory for this request: ${
        err instanceof Error ? err.message : 'unknown error'
      }`
    )
    return memoryRateLimit(key, limit, windowSec, now)
  }
}

/** True when the shared Redis backend will be used by rateLimitAsync. */
export function rateLimitBackend(): 'redis' | 'memory' {
  return redisConfigured ? 'redis' : 'memory'
}

/**
 * Remaining/reset for a key without consuming a slot (in-memory backend
 * only; pass `limit` to get a true remaining count).
 */
export function rateLimitStatus(
  key: string,
  limit?: number
): { remaining: number; resetInSec: number } | null {
  const bucket = store.get(key)
  if (!bucket) return null
  const now = Date.now()
  if (bucket.resetAt <= now) return null
  return {
    remaining: limit === undefined ? bucket.count : Math.max(0, limit - bucket.count),
    resetInSec: Math.ceil((bucket.resetAt - now) / 1000),
  }
}

/** Reset a bucket (testing, or after a success that should clear the counter). */
export function resetRateLimit(key: string): void {
  store.delete(key)
}

// Exposed for tests/debug only.
export function _dumpRateLimitStore() {
  return Array.from(store.entries())
}
