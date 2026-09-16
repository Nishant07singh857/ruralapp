// Frontend API fetch helper. Auto-injects mock-session header.
'use client'

const API_BASE = '/api/v1'

export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: { code: string; message: string; request_id?: string }
}

function readSession(): { userId: string; role: string; name: string; email: string; pharmacyId?: string; doctorId?: string; patientId?: string } | null {
  if (typeof window === 'undefined') return null
  // Zustand persists under 'swasth-store'; session is a key inside the persisted state.
  try {
    const raw = localStorage.getItem('swasth-store')
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.state?.session ?? null
  } catch {
    return null
  }
}

async function request<T = any>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string>),
  }
  const session = readSession()
  if (session) {
    try {
      headers['x-mock-session'] = btoa(JSON.stringify(session))
    } catch {}
  }
  try {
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
  del: <T = any>(path: string, init?: RequestInit) => request<T>(path, { ...init, method: 'DELETE' }),
}

export { request }
