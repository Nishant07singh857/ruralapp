// In-memory rate limiter for Next.js Route Handlers.
//
// Uses a Map<key, { count: number; resetAt: number }> with periodic cleanup of
// expired entries. Single-process only — sufficient for the sandbox dev server
// (one next-server worker) and SQLite. For multi-instance production, swap
// with Redis or Upstash.
//
// Usage:
//   import { rateLimit } from '@/lib/rate-limit'
//   if (!rateLimit(`login:${email}`, 5, 60)) { return tooMany() }

interface Bucket {
  count: number
  resetAt: number // epoch ms
}

const store = new Map<string, Bucket>()
let lastCleanup = 0
const CLEANUP_INTERVAL_MS = 60 * 1000 // cleanup every 60s

function maybeCleanup() {
  const now = Date.now()
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return
  lastCleanup = now
  for (const [k, v] of store.entries()) {
    if (v.resetAt <= now) store.delete(k)
  }
}

/**
 * Returns true if the request is allowed, false if rate limit is exceeded.
 *
 * @param key       Unique identifier for the bucket (e.g. `login:${email}`, `register:ip:1.2.3.4`)
 * @param limit      Max requests allowed in the window
 * @param windowSec  Window size in seconds
 */
export function rateLimit(key: string, limit: number, windowSec: number): boolean {
  maybeCleanup()
  const now = Date.now()
  const bucket = store.get(key)
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowSec * 1000 })
    return true
  }
  if (bucket.count >= limit) {
    return false
  }
  bucket.count += 1
  return true
}

/**
 * Returns the remaining requests and reset time (sec) for a key without consuming a slot.
 */
export function rateLimitStatus(key: string): { remaining: number; resetInSec: number } | null {
  const bucket = store.get(key)
  if (!bucket) return null
  const now = Date.now()
  if (bucket.resetAt <= now) return null
  return {
    remaining: Math.max(0, bucket.count),
    resetInSec: Math.ceil((bucket.resetAt - now) / 1000),
  }
}

/**
 * Reset a bucket (useful for testing or after a successful action that should
 * reset the counter).
 */
export function resetRateLimit(key: string): void {
  store.delete(key)
}

// Exposed for tests/debug only.
export function _dumpRateLimitStore() {
  return Array.from(store.entries())
}
