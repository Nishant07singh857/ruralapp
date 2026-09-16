import { NextResponse } from 'next/server'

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

// ---------- Mock session (MVP only — no real auth; demo logins pick role) ----------
// In production this would be a JWT/session cookie validated server-side.
// We store a signed mock session in localStorage on the client and pass it
// through `x-mock-session` header for ALL data-mutating endpoints.

export interface MockSession {
  userId: string
  role: string
  name: string
  email: string
  pharmacyId?: string
  doctorId?: string
  patientId?: string
}

export function getSession(req: Request): MockSession | null {
  const header = req.headers.get('x-mock-session')
  if (!header) return null
  try {
    const parsed = JSON.parse(Buffer.from(header, 'base64').toString('utf-8')) as MockSession
    if (!parsed.userId || !parsed.role) return null
    return parsed
  } catch {
    return null
  }
}

export function requireSession(req: Request): MockSession | null {
  return getSession(req)
}

export function requireRole(req: Request, roles: string[]): MockSession | null {
  const s = getSession(req)
  if (!s) return null
  if (!roles.includes(s.role)) return null
  return s
}
