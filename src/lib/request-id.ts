// Generates a unique request ID per request and exposes a helper to set the
// `x-request-id` response header on a Next.js Response.
//
// The request ID is also surfaced in API error bodies (see `@/lib/api`'s
// `fail()` helper) so users can quote it to support.

import { randomUUID } from 'crypto'
import { NextResponse } from 'next/server'

export const REQUEST_ID_HEADER = 'x-request-id'

/**
 * Generate a fresh request ID. Uses crypto.randomUUID when available
 * (Node 19+ / Web Crypto), falls back to a best-effort UUIDv4-ish string.
 */
export function newRequestId(): string {
  try {
    if (typeof randomUUID === 'function') return randomUUID()
  } catch {
    // ignore — fall through to manual generation
  }
  // RFC 4122 v4-ish fallback
  const hex = '0123456789abcdef'
  let out = ''
  for (let i = 0; i < 32; i++) {
    if (i === 8 || i === 12 || i === 16 || i === 20) out += '-'
    out += hex[Math.floor(Math.random() * 16)]
  }
  return out
}

/**
 * Echo back an inbound `x-request-id` if provided (so the caller can correlate
 * its own logs with ours); otherwise mint a new one.
 */
export function getOrNewRequestId(req: Request): string {
  const inbound = req.headers.get(REQUEST_ID_HEADER)
  if (inbound && inbound.length >= 8 && inbound.length <= 128) return inbound
  return newRequestId()
}

/**
 * Set the `x-request-id` response header on a NextResponse (immutable copy).
 * Returns a new NextResponse with the header applied; the body is preserved.
 */
export function withRequestId(res: NextResponse, requestId: string): NextResponse {
  // Re-clone so we can attach headers safely without mutating the original.
  const headers = new Headers(res.headers)
  headers.set(REQUEST_ID_HEADER, requestId)
  return new NextResponse(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  })
}
