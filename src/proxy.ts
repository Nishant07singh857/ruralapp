// Global API guard (Next 16 proxy, Node runtime): two defaults every
// /api/* route gets even when it forgets to opt in —
//   1. Cache-Control: no-store on EVERY /api/* response, no exemptions
//      (HIGH 25): all API reads are auth-gated/per-user (coupons included),
//      and public/sw.js likewise never caches API responses.
//   2. A generous per-IP ceiling on EVERY method (audit C-H04: GETs
//      were unlimited — public catalogue scraping / authenticated read
//      abuse had no backpressure). Policy lives in
//      src/lib/api-rate-policy.ts: mutations 120/min, GET 300/min,
//      public catalogue GET 120/min (env-tunable). Auth/OTP/AI routes
//      keep their stricter per-route limits on top. Webhooks,
//      cron-secret system routes, health and the SSE stream are exempt.
import { NextRequest, NextResponse } from 'next/server'
import { rateLimitAsync } from '@/lib/rate-limit'
import { apiRatePolicy } from '@/lib/api-rate-policy'
import { clientIp } from '@/lib/client-ip'
import { verifySession } from '@/lib/auth'
import { MUST_CHANGE_PASSWORD_ERROR, mustChangePasswordBlocks } from '@/lib/admin-create-user'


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
  const policy = apiRatePolicy(req.method, pathname)
  if (policy) {
    const decision = await rateLimitAsync(
      `rl:${policy.bucket}:${clientIp(req.headers)}`,
      policy.limit,
      policy.windowSec,
    )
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
  res.headers.set('Cache-Control', 'no-store')
  return res
}

export const config = {
  matcher: '/api/:path*',
}
