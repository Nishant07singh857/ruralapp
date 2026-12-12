import { NextResponse } from 'next/server'
import { verifySession, type SessionPayload } from '@/lib/auth'

export const VERSION = 'v1'

export type ApiError = {
  code: string
  message: string
  details?: unknown
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data }, { status })
}

export function fail(error: ApiError, status = 400, requestId?: string) {
  return NextResponse.json(
    {
      success: false,
      error: { ...error, ...(requestId ? { request_id: requestId } : {}) },
    },
    { status }
  )
}

export function notFound(message = 'Resource not found') {
  return fail({ code: 'NOT_FOUND', message }, 404)
}

export function unauthorized(message = 'Unauthorized') {
  return fail({ code: 'UNAUTHORIZED', message }, 401)
}

export function forbidden(message = 'Forbidden') {
  return fail({ code: 'FORBIDDEN', message }, 403)
}

export function badRequest(message: string, code = 'BAD_REQUEST') {
  return fail({ code, message }, 400)
}

export function paginate<T extends any[]>(items: T, page: number, pageSize: number) {
  const start = (page - 1) * pageSize
  const end = start + pageSize
  const slice = items.slice(start, end) as T
  return {
    items: slice,
    page,
    pageSize,
    total: items.length,
    totalPages: Math.ceil(items.length / pageSize) || 1,
  }
}

// ---------- Real JWT-based session ----------
// Reads session from HTTP-only cookie 'swasth-token' (verified via jose).
// Falls back to x-mock-session header for backward compat during migration.

export type MockSession = SessionPayload

export async function getSession(req: Request): Promise<MockSession | null> {
  // 1. Try JWT cookie
  const cookieHeader = req.headers.get('cookie') || ''
  const cookies = Object.fromEntries(
    cookieHeader.split(';').map((c) => {
      const [k, ...v] = c.trim().split('=')
      return [k, v.join('=')]
    })
  )
  const token = cookies['swasth-token']
  if (token) {
    const session = await verifySession(token)
    if (session) return session
  }

  return null
}

export async function requireSession(req: Request): Promise<MockSession | null> {
  return getSession(req)
}

export async function requireRole(req: Request, roles: string[]): Promise<MockSession | null> {
  const s = await getSession(req)
  if (!s) return null
  if (!roles.includes(s.role)) return null
  return s
}
