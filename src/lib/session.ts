// Mock session stored client-side. Persisted in localStorage.
// Sent to backend via `x-mock-session` header on every authenticated API call.

export interface MockSession {
  userId: string
  role: string
  name: string
  email: string
  pharmacyId?: string
  doctorId?: string
  patientId?: string
  labId?: string
  roles?: string[]
  familyMemberId?: string
  assistedBy?: string
  scope?: string[]
  mustChangePassword?: boolean // admin-created ID on temp password: forced-change gate before dashboard
  preferredLanguage?: string // server profile language (re-audit 2B): applied on login when no explicit local choice
}

export const SESSION_KEY = 'swasth-session'
export const LANG_KEY = 'swasth-lang'

export function getSession(): MockSession | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as MockSession) : null
  } catch {
    return null
  }
}

export function setSession(s: MockSession | null) {
  if (typeof window === 'undefined') return
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s))
  else localStorage.removeItem(SESSION_KEY)
}

export function sessionHeader(s?: MockSession | null): Record<string, string> {
  const session = s ?? getSession()
  if (!session) return {}
  try {
    return { 'x-mock-session': btoa(JSON.stringify(session)) }
  } catch {
    return {}
  }
}

export function getLang(): 'en' | 'hi' {
  if (typeof window === 'undefined') return 'en'
  return (localStorage.getItem(LANG_KEY) as 'en' | 'hi') || 'en'
}

export function setLang(l: 'en' | 'hi') {
  if (typeof window === 'undefined') return
  localStorage.setItem(LANG_KEY, l)
}

