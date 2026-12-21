// Generic-500 error envelope for API route handlers (AI KAIN audit item 15).
//
// Every route handler is wrapped by either withObservability (which already
// returns this same generic envelope on uncaught errors) or this wrapper.
// An uncaught error NEVER reaches the client with its raw message/stack:
// the client gets { success:false, error:{ code:'INTERNAL_ERROR',
// message:'An internal error occurred...', request_id } } with HTTP 500,
// and the real error is logged server-side with the same request_id so
// support can correlate. Domain errors a handler deliberately converts to
// a 4xx response inside the handler are untouched (they return, not throw).
//
// Next.js control-flow errors (redirect/notFound/dynamic-usage digests)
// are rethrown so the framework can handle them.

import { NextResponse } from 'next/server'
import { log } from '@/lib/logger'
import { getOrNewRequestId, REQUEST_ID_HEADER } from '@/lib/request-id'

export const INTERNAL_ERROR_MESSAGE =
  'An internal error occurred. Please quote the request ID when contacting support.'

/**
 * Sanitise an upstream/provider error for the client (audit item 15):
 * the provider's raw message (which can carry config names, internal
 * URLs, or account detail) is NEVER forwarded. A well-formed machine
 * code and a sane HTTP status are preserved so clients can still branch;
 * the message is always our own fallback text. Log the original error
 * server-side at the call site if it is needed for debugging.
 */
export function safeProviderError(
  err: unknown,
  fallback: { code: string; message: string; status?: number },
): { code: string; message: string; status: number } {
  const rawCode = (err as { code?: unknown } | null)?.code
  const code =
    typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(rawCode)
      ? rawCode
      : fallback.code
  const rawStatus = (err as { status?: unknown } | null)?.status
  const status =
    typeof rawStatus === 'number' && Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599
      ? rawStatus
      : (fallback.status ?? 502)
  return { code, message: fallback.message, status }
}

function isNextControlFlowError(err: unknown): boolean {
  const digest = (err as { digest?: unknown } | null)?.digest
  return typeof digest === 'string' && digest.startsWith('NEXT_')
}

export function withApiErrorEnvelope<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response> | Response,
): (...args: Args) => Promise<Response> {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args)
    } catch (err) {
      if (isNextControlFlowError(err)) throw err
      const req = args[0] as Request | undefined
      let requestId: string
      let method = 'UNKNOWN'
      let path = '/'
      try {
        requestId = req ? getOrNewRequestId(req) : getOrNewRequestId(new Request('http://localhost/'))
        method = req?.method || method
        path = req ? new URL(req.url).pathname : path
      } catch {
        requestId = getOrNewRequestId(new Request('http://localhost/'))
      }
      log.error({
        msg: `${method} ${path} 500 — unhandled error`,
        requestId,
        method,
        path,
        status: 500,
        err,
      })
      const res = NextResponse.json(
        {
          success: false,
          error: {
            code: 'INTERNAL_ERROR',
            message: INTERNAL_ERROR_MESSAGE,
            request_id: requestId,
          },
        },
        { status: 500 },
      )
      res.headers.set(REQUEST_ID_HEADER, requestId)
      return res
    }
  }
}
