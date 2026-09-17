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
