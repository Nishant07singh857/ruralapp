// Frontend API fetch helper. Auto-sends JWT cookie (browser default) + x-mock-session header (legacy).
'use client'

import { useAppStore } from '@/store/app-store'

const API_BASE = '/api/v1'

/**
 * Money boundary: ALL money in the API/DB is integer PAISE (BigInt columns).
 * The server serializes BigInt as a JSON number today, but a serializer change
 * could emit strings — accept string | number | bigint and normalize to an
 * integer-paise number (safe: paise amounts here are far below 2^53).
 * Returns 0 for null/undefined/non-numeric input; use paiseOfOrNull when the
 * distinction matters for display.
 */
export type PaiseLike = string | number | bigint | null | undefined

export function paiseOf(value: PaiseLike): number {
  if (value == null) return 0
  if (typeof value === 'bigint') return Number(value)
  if (typeof value === 'string') {
    const n = Number(value)
    return Number.isFinite(n) ? Math.trunc(n) : 0
  }
  return Number.isFinite(value) ? Math.trunc(value) : 0
}

export function paiseOfOrNull(value: PaiseLike): number | null {
  if (value == null) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const n = paiseOf(value)
  return typeof value === 'number' && !Number.isFinite(value) ? null : n
}

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: { code: string; message: string; request_id?: string }
}

// Read session from the in-memory Zustand store only. Session/PHI is
// deliberately NOT persisted to localStorage (HIGH 25, shared devices);
// after a reload it is restored from the httpOnly auth cookie.
function readSession(): { userId: string; role: string; name: string; email: string; pharmacyId?: string; doctorId?: string; patientId?: string } | null {
  try {
    return (useAppStore as any)?.getState?.()?.session ?? null
  } catch {
    return null
  }
}

// Session-expired handling: called when API returns 401 with code UNAUTHORIZED.
// Clears the session in Zustand, shows a toast, and lets the app-shell route
// the user back to the login screen (since session is null).
function handleSessionExpired() {
  try {
    // Zustand store is a singleton — safe to access via useAppStore.getState()
    const store = useAppStore as any
    if (store?.getState) {
      const s = store.getState()
      if (s && typeof s.setSession === 'function') {
        s.setSession(null)
      }
    }
  } catch {
    // ignore — store may not be ready (rare)
  }
  // Toast
  try {
    // Lazy import to avoid circular import issues
    import('sonner').then(({ toast }) => {
      toast.error('Session expired, please log in again')
    })
  } catch {}
}

async function request<T = any>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
  const headers: Record<string, string> = {
    // FormData must let the browser set the multipart boundary itself.
    ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    ...(init.headers as Record<string, string>),
  }
  // Note: cookies (including JWT cookie 'swasth-token') are automatically sent by the browser.
  // We also send the legacy x-mock-session header for backward compatibility during migration.
  const session = readSession()
  if (session) {
    try {
      headers['x-mock-session'] = btoa(JSON.stringify(session))
    } catch {}
  }
  try {
    // credentials: 'same-origin' (default) sends cookies
    const res = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' })
    const text = await res.text()
    let json: ApiResponse<T>
    try {
      json = text ? JSON.parse(text) : ({ success: false } as any)
    } catch {
      throw new Error(`Invalid JSON response from ${path}`)
    }
    if (!res.ok || !json.success) {
      const msg = json.error?.message || `Request failed (${res.status})`
      const err = new Error(msg) as any
      err.code = json.error?.code
      err.status = res.status
      err.raw = json
      // Session-expired interceptor
      if (res.status === 401 && json.error?.code === 'UNAUTHORIZED') {
        handleSessionExpired()
      }
      // Forced password change: server blocked this API because the
      // admin-created ID is still on its temporary password. Flip the
      // gate on in the store (no navigation side-effects) so AppShell
      // swaps the dashboard for the forced-change screen immediately.
      if (res.status === 403 && json.error?.code === 'MUST_CHANGE_PASSWORD') {
        try {
          const store = useAppStore as any
          const s = store?.getState?.()
          if (s?.session && !s.session.mustChangePassword) {
            store.setState({ session: { ...s.session, mustChangePassword: true } })
          }
        } catch { /* gate also reads the login claim */ }
      }
      throw err
    }
    return json.data as T
  } catch (e: any) {
    if (e?.code) throw e
    const wrapped: any = new Error(e?.message?.includes('Failed to fetch') ? 'Network error. Please check your connection.' : (e?.message || 'Network error'))
    wrapped.code = 'NETWORK_ERROR'
    throw wrapped
  }
}

export const api = {
  get: <T = any>(path: string, init?: RequestInit) => request<T>(path, { ...init, method: 'GET' }),
  post: <T = any>(path: string, body?: unknown, init?: RequestInit) =>
    request<T>(path, { ...init, method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T = any>(path: string, body?: unknown, init?: RequestInit) =>
    request<T>(path, { ...init, method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  put: <T = any>(path: string, body?: unknown, init?: RequestInit) =>
    request<T>(path, { ...init, method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  del: <T = any>(path: string, body?: unknown, init?: RequestInit) =>
    request<T>(path, { ...init, method: 'DELETE', body: body ? JSON.stringify(body) : undefined }),
  postForm: <T = any>(path: string, form: FormData) =>
    request<T>(path, { method: 'POST', body: form }),
}

export { request }
