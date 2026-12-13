// Global API guard (Next 16 proxy, Node runtime): two defaults every
// /api/* route gets even when it forgets to opt in —
//   1. Cache-Control: no-store, so PHI/auth/payment responses are never
//      stored by browsers or intermediaries. The only exemption is the
//      public catalogue GET allowlist the service worker may cache for
//      offline browsing (kept identical to public/sw.js).
//   2. A generous per-IP ceiling on mutating methods, so routes without
//      their own withRateLimit (search, support, reviews, ...) still have
//      abuse backpressure. Auth/OTP/AI routes keep their stricter
//      per-route limits on top. Webhooks and cron-secret system routes
//      are exempt: they authenticate by signature/secret and arrive from
//      provider IPs that must not be throttled into retry storms.
import { NextRequest, NextResponse } from 'next/server'
import { rateLimitAsync } from '@/lib/rate-limit'
import { clientIp } from '@/lib/client-ip'
import { verifySession } from '@/lib/auth'
import { MUST_CHANGE_PASSWORD_ERROR, mustChangePasswordBlocks } from '@/lib/admin-create-user'

const PUBLIC_CACHEABLE_GET = [
  /^\/api\/v1\/medicines(\?|$)/,
  /^\/api\/v1\/medicines\/search(\?|$)/,
  /^\/api\/v1\/pharmacies(\?|$)/,
  /^\/api\/v1\/labs(\?|$)/,
  /^\/api\/v1\/coupons(\?|$)/,
]

const RATE_LIMIT_EXEMPT = [
  /^\/api\/v1\/payments\/webhook$/,
  /^\/api\/v1\/subscriptions\/webhook$/,
  /^\/api\/v1\/insurance\/callback$/,
  /^\/api\/v1\/system\//,
  /^\/api\/v1\/health$/,
]

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  // 0. Admin-created ID still on its temporary password: typed 403 for
  // every API except change-password/logout/refresh/universal, so the UI
  // can route straight to the forced-change screen. Claim is re-checked
  // against the DB flag in getSession (stale claims cannot bypass).
  const token = req.cookies.get('swasth-token')?.value
  if (token) {
    try {
      const session = await verifySession(token)
      if (session && mustChangePasswordBlocks(session.mustChangePassword, req.method, pathname)) {
        return NextResponse.json(
          { success: false, error: { ...MUST_CHANGE_PASSWORD_ERROR } },
          { status: 403, headers: { 'Cache-Control': 'no-store' } },
        )
      }
    } catch { /* secret misconfig: route-level auth fails closed anyway */ }
  }
  const cacheable =
    req.method === 'GET' && PUBLIC_CACHEABLE_GET.some((re) => re.test(pathname))

  if (MUTATING.has(req.method) && !RATE_LIMIT_EXEMPT.some((re) => re.test(pathname))) {
    const limit = Math.max(1, Number(process.env.API_MUTATION_RATE_LIMIT) || 120)
    const decision = await rateLimitAsync(`rl:api-mutation:${clientIp(req.headers)}`, limit, 60)
    if (!decision.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
        },
        {
          status: 429,
          headers: { 'Retry-After': String(decision.resetInSec), 'Cache-Control': 'no-store' },
        },
      )
    }
  }

  const res = NextResponse.next()
  if (!cacheable) res.headers.set('Cache-Control', 'no-store')
  return res
}

export const config = {
  matcher: '/api/:path*',
}
