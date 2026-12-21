// HOF wrapper that applies rate limiting to a Next.js Route Handler.
//
// Usage:
//   export const POST = withRateLimit({ limit: 30, windowSec: 60, name: 'login',
//     account: { limit: 5, windowSec: 60, fields: ['email'] } }, handler)
//
// Two independent buckets when `account` is set (audit item 30):
//   - IP bucket (`limit`/`windowSec`): generous, stops one source flooding.
//     On its own it punished shared NAT / clinic Wi-Fi — the 6th real user
//     behind one IP was blocked — so auth routes keep this loose.
//   - Account bucket (`account.limit`/`account.windowSec`): strict, keyed by
//     the account identifier in the JSON body (email/phone), hashed so no
//     PII sits in Redis/memory keys. Rotating IPs does not reset it.
// A request must pass BOTH. Body is read via req.clone(), so the handler
// still receives it intact. If the body has no usable identifier, only the
// IP bucket applies (handler validation rejects the request anyway).
//
// Returns 429 Too Many Requests if either limit is exceeded.

import { createHash } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { rateLimitAsync, type RateLimitDecision } from '@/lib/rate-limit'
import { clientIp } from '@/lib/client-ip'

export interface RateLimitOptions {
  /** Per-IP limit. Keep generous on auth routes (shared NAT). */
  limit: number
  windowSec: number
  /** Short route identifier (e.g. 'login', 'register', 'send-otp'). Strongly recommended. */
  name?: string
  keyFn?: (req: NextRequest) => string
  message?: string
  /** Deny when Redis configured-but-down / required-but-unconfigured (auth routes). */
  failClosed?: boolean
  /** Strict per-account bucket keyed by a body field (first non-empty wins). */
  account?: { limit: number; windowSec: number; fields: string[] }
}

/** Normalise an account identifier for bucketing (email case / phone format). */
export function normalizeAccountId(raw: string): string {
  const v = raw.trim().toLowerCase()
  // Phone-like: keep digits, drop country-code/trunk prefixes so
  // +91 98XXX, 098XXX and 98XXX share one bucket.
  const digits = v.replace(/\D/g, '')
  if (/^[+\d][\d\s-]*$/.test(v) && digits.length >= 10) return digits.slice(-10)
  return v
}

/** Hashed account bucket key — raw email/phone never enters the store. */
export function accountRateKey(name: string, identifier: string): string {
  const hash = createHash('sha256').update(normalizeAccountId(identifier)).digest('hex').slice(0, 24)
  return `rl:${name}:acct:${hash}`
}

async function accountIdentifier(req: NextRequest, fields: string[]): Promise<string | null> {
  try {
    const body = await req.clone().json()
    for (const f of fields) {
      const v = body?.[f]
      if (typeof v === 'string' && v.trim()) return v
    }
  } catch {
    // Non-JSON / empty body: IP bucket only; handler validation rejects.
  }
  return null
}

function tooMany(decision: RateLimitDecision, message?: string) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: message || 'Too many requests. Please slow down.',
      },
    },
    { status: 429, headers: { 'Retry-After': String(decision.resetInSec) } }
  )
}

/**
 * Wrap a Route Handler with rate limiting.
 */
export function withRateLimit<TArgs = unknown>(
  opts: RateLimitOptions,
  handler: (req: NextRequest, ctx: TArgs) => Promise<Response> | Response,
): (req: NextRequest, ctx: TArgs) => Promise<Response> {
  return async (req: NextRequest, ctx: TArgs) => {
    // Account bucket first: strictest, and a denied account attempt should
    // not burn the shared-IP budget of everyone behind the same NAT.
    if (opts.account) {
      const identifier = await accountIdentifier(req, opts.account.fields)
      if (identifier) {
        const decision = await rateLimitAsync(
          accountRateKey(opts.name ?? 'route', identifier),
          opts.account.limit,
          opts.account.windowSec,
          { failClosed: opts.failClosed }
        )
        if (!decision.allowed) return tooMany(decision, opts.message)
      }
    }
    const ip = clientIp(req.headers)
    const parts: string[] = ['rl']
    if (opts.name) parts.push(opts.name)
    parts.push(ip)
    let extra = ''
    if (opts.keyFn) {
      try {
        extra = ':' + opts.keyFn(req)
      } catch {
        // ignore keyFn errors — fall back to IP-only limit
      }
    }
    const key = `${parts.join(':')}${extra}`
    const decision = await rateLimitAsync(key, opts.limit, opts.windowSec, { failClosed: opts.failClosed })
    if (!decision.allowed) return tooMany(decision, opts.message)
    return handler(req, ctx)
  }
}

/**
 * Convenience: combine IP + an arbitrary string. Useful when the handler has
 * already parsed a body and we want to also rate-limit per user/email.
 */
export function rateKey(...parts: (string | undefined | null)[]): string {
  return parts.filter(Boolean).join(':')
}
