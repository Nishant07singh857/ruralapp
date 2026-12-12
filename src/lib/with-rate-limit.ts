// HOF wrapper that applies in-memory rate limiting to a Next.js Route Handler.
//
// Usage:
//   export const POST = withRateLimit({ limit: 5, windowSec: 60, name: 'login' }, async (req) => { ... })
//
// The wrapper computes a rate-limit key from:
//   - the IP (x-forwarded-for or x-real-ip) — falls back to 'anon'
//   - the optional `name` (RECOMMENDED) — a short, route-specific identifier so
//     buckets are not shared across routes that happen to share an IP. Without
//     `name`, calling login (limit 5) five times would also consume the budget
//     for every other IP-only route (send-otp, register, etc.) on the same IP.
//   - the optional `keyFn` callback, which receives the request and can return
//     an additional identifier (e.g. an email from a parsed body). Use `keyFn`
//     carefully: it must be cheap and synchronous and MUST NOT consume the
//     request body (the body is read once by Next.js). The original handler
//     still receives the request intact (body re-readable via req.json()/req.text()).
//
// Returns 429 Too Many Requests if rate limit is exceeded.

import { NextRequest, NextResponse } from 'next/server'
import { rateLimitAsync } from '@/lib/rate-limit'

export interface RateLimitOptions {
  limit: number
  windowSec: number
  /** Short route identifier (e.g. 'login', 'register', 'send-otp'). Strongly recommended. */
  name?: string
  keyFn?: (req: NextRequest) => string
  message?: string
  /** Deny when Redis configured-but-down / required-but-unconfigured (auth routes). */
  failClosed?: boolean
}

function getIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  const real = req.headers.get('x-real-ip')
  if (real) return real.trim()
  return 'anon'
}

/**
 * Wrap a Route Handler with rate limiting.
 */
export function withRateLimit<TArgs = unknown>(
  opts: RateLimitOptions,
  handler: (req: NextRequest, ctx: TArgs) => Promise<Response> | Response,
): (req: NextRequest, ctx: TArgs) => Promise<Response> {
  return async (req: NextRequest, ctx: TArgs) => {
    const ip = getIp(req)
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
    if (!decision.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'RATE_LIMITED',
            message: opts.message || 'Too many requests. Please slow down.',
          },
        },
        { status: 429, headers: { 'Retry-After': String(decision.resetInSec) } }
      )
    }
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
