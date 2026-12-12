// HOF wrapper that adds observability to a Next.js Route Handler:
//   - Generates (or echoes) a per-request ID and sets it on the `x-request-id`
//     response header so users + support can correlate.
//   - Logs the request method, path, status, and latency (pino-style JSON via
//     `@/lib/logger`).
//   - Logs userId + role from the session (best-effort — does NOT fail the
//     request if the session can't be read; public routes work fine).
//   - On uncaught errors, returns a 500 with the request_id in the body and
//     logs the error with stack.
//
// Usage:
//   export const POST = withObservability('auth.login', async (req) => { ... })
//   export const POST = withObservability('orders.create', withRateLimit(opts, handler))
//
// The wrapper is composable: rate-limit runs INSIDE observability so a 429
// response still gets a request_id and an observability log line.

import { NextRequest, NextResponse } from 'next/server'
import { log } from '@/lib/logger'
import { getOrNewRequestId, withRequestId, REQUEST_ID_HEADER } from '@/lib/request-id'
import { getSession } from '@/lib/api'
import { recordApiTiming, SLOW_REQUEST_MS } from '@/lib/api-timing'

export interface ObservabilityOptions {
  /** Short route identifier, e.g. 'auth.login', 'orders.create'. Required. */
  name: string
  /**
   * If true (default), the wrapper calls `getSession(req)` once to log the
   * userId + role. Set to false for public routes that should not pay the JWT
   * verify cost (e.g. health check).
   */
  readSession?: boolean
}

function buildPath(req: NextRequest): string {
  try {
    return req.nextUrl?.pathname || req.url || '/'
  } catch {
    return '/'
  }
}

function jsonResponse(body: unknown, status: number, requestId: string): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set(REQUEST_ID_HEADER, requestId)
  return res
}

export function withObservability<TArgs = unknown>(
  opts: ObservabilityOptions,
  handler: (req: NextRequest, ctx: TArgs) => Promise<Response> | Response,
): (req: NextRequest, ctx: TArgs) => Promise<Response> {
  const { name, readSession = true } = opts
  return async (req: NextRequest, ctx: TArgs) => {
    const requestId = getOrNewRequestId(req)
    const start = Date.now()
    const method = req.method || 'GET'
    const path = buildPath(req)

    // Best-effort session read for logging only.
    let userId: string | undefined
    let role: string | undefined
    if (readSession) {
      try {
        const session = await getSession(req)
        if (session) {
          userId = session.userId
          role = session.role
        }
      } catch {
        // ignore — observability must never affect the request
      }
    }

    try {
      const res = await handler(req, ctx)

      // If the handler returned a NextResponse, attach our request id.
      let finalRes: NextResponse
      if (res instanceof NextResponse) {
        finalRes = withRequestId(res, requestId)
      } else {
        // Plain Response — wrap in a NextResponse to attach the header.
        finalRes = new NextResponse(res.body, {
          status: res.status,
          statusText: res.statusText,
          headers: res.headers,
        })
        finalRes.headers.set(REQUEST_ID_HEADER, requestId)
      }

      const latencyMs = Date.now() - start
      recordApiTiming(name, latencyMs, finalRes.status)
      finalRes.headers.set('Server-Timing', `app;dur=${latencyMs}`)
      if (latencyMs > SLOW_REQUEST_MS) {
        log.warn({ msg: `${name} SLOW ${latencyMs}ms`, requestId, route: name, method, path, status: finalRes.status, latencyMs })
      }
      log.info({
        msg: `${name} ${method} ${finalRes.status}`,
        requestId,
        route: name,
        method,
        path,
        status: finalRes.status,
        latencyMs,
        userId,
        role,
      })
      return finalRes
    } catch (err: any) {
      const latencyMs = Date.now() - start
      recordApiTiming(name, latencyMs, 500)
      log.error({
        msg: `${name} ${method} 500 — unhandled error`,
        requestId,
        route: name,
        method,
        path,
        status: 500,
        latencyMs,
        userId,
        role,
        err,
      })
      return jsonResponse(
        {
          success: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: 'An internal error occurred. Please quote the request ID when contacting support.',
            request_id: requestId,
          },
        },
        500,
        requestId,
      )
    }
  }
}
