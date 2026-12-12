// Helper to make Next.js responses include Set-Cookie headers properly.
// In Next.js Route Handlers, Set-Cookie must be set on the response via .cookies.set().

import { NextResponse } from 'next/server'
import { setAuthCookie, clearAuthCookie, TOKEN_COOKIE_NAME } from '@/lib/auth'

// Attach auth cookie to a NextResponse
export function withAuthCookie(res: NextResponse, token: string, maxAgeSec?: number): NextResponse {
  res.cookies.set({
    name: TOKEN_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSec ?? 7 * 24 * 60 * 60,
    secure: process.env.NODE_ENV === 'production',
  })
  return res
}

export function clearAuthCookieResponse(res: NextResponse): NextResponse {
  res.cookies.set({
    name: TOKEN_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
  return res
}

// Wrap a json success response with optional cookie
export function okWithCookie<T>(data: T, token?: string, status = 200): NextResponse {
  const res = NextResponse.json({ success: true, data }, { status })
  if (token) withAuthCookie(res, token)
  return res
}

export function logoutResponse(): NextResponse {
  const res = NextResponse.json({ success: true, data: { ok: true } })
  clearAuthCookieResponse(res)
  return res
}

export { setAuthCookie, clearAuthCookie }

// --- Universal login refresh cookie (long-lived, rotating, httpOnly) ---
import { REFRESH_COOKIE_NAME, REFRESH_TTL_SEC } from '@/lib/universal-login'

export function withRefreshCookie(res: NextResponse, refreshToken: string): NextResponse {
  res.cookies.set({
    name: REFRESH_COOKIE_NAME,
    value: refreshToken,
    httpOnly: true,
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TTL_SEC,
    secure: process.env.NODE_ENV === 'production',
  })
  return res
}

export function clearRefreshCookie(res: NextResponse): NextResponse {
  res.cookies.set({ name: REFRESH_COOKIE_NAME, value: '', httpOnly: true, sameSite: 'lax', path: '/api/v1/auth', maxAge: 0 })
  return res
}

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') || ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return null
}
