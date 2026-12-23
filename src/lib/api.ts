import { NextResponse } from 'next/server'
import { verifySession, type SessionPayload } from '@/lib/auth'
import { db } from '@/lib/db'
import { isAccessRevoked, isTokenVersionCurrent } from '@/lib/session-revocation'
import { assistedScopeAllows, isAssistedSession } from '@/lib/universal-login'
import { normalizeRoles } from '@/lib/role-home'
import { mustChangePasswordBlocks } from '@/lib/admin-create-user'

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
// The legacy x-mock-session header is NOT trusted server-side; cookie only.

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
    if (session) {
      // Session revocation (180d): one PK lookup; legacy tokens without tv
      // accepted only while tokenVersion is still 0. A lookup error of ANY
      // kind denies (fail closed) — see catch below.
      // Assisted sessions (family/ASHA helping with patient OTP consent)
      // may ONLY touch their allowlisted routes — scope is enforced here,
      // server-side, on every request; the assistant cannot widen it.
      if (isAssistedSession(session)) {
        let pathname = ''
        try { pathname = new URL(req.url).pathname } catch { return null }
        if (!assistedScopeAllows(session.scope, req.method, pathname, session.assistedBy)) return null
      }
      try {
        const u = await (db as any).user.findUnique({
          where: { id: session.userId },
          select: { tokenVersion: true, role: true, active: true, mustChangePassword: true, userRoles: { include: { role: { select: { name: true } } } } },
        })
        if (!u || !u.active) return null
        // Admin-created ID still on its temporary password: block every API
        // except change-password/logout/refresh/universal (DB flag, so a
        // stale JWT claim cannot bypass; proxy returns the typed 403).
        session.mustChangePassword = Boolean(u.mustChangePassword)
        if (mustChangePasswordBlocks(u.mustChangePassword, req.method, new URL(req.url).pathname)) return null
        if (!isTokenVersionCurrent(session.tv, u.tokenVersion ?? 0).ok) return null
        // Per-session logout denylist (audit C-H02): a token whose jti
        // or device-session sid was denylisted at logout is dead even
        // though its signature/expiry/tv are fine. DB error -> catch
        // below denies (fail closed).
        if (await isAccessRevoked(db as never, session)) return null
        // Universal login: the ACTIVE role claim must still be held in DB.
        // Revoking a role (or deactivating) takes effect on the next
        // request, not at JWT expiry. Client role values are never trusted.
        const held = normalizeRoles((u.userRoles ?? []).map((ur: any) => ur.role?.name), u.role)
        // No held role in DB = no session (never invent/fall back to the
        // JWT claim); a revoked/unknown-role identity fails closed.
        if (!held.length || !held.includes(session.role as never)) return null
        session.roles = held
      } catch {
        // Fail closed (security fix 2026-12-16): ANY DB error during the
        // per-request auth re-check denies the session. The previous
        // regex-based skip (tokenVersion|column|does not exist) let a
        // crafted/partial DB failure bypass active/role/revocation
        // checks entirely and return the raw JWT session.
        return null
      }
      return session
    }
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

/**
 * Role gate with correct HTTP semantics (final-audit F2): no/invalid
 * session -> 401 UNAUTHORIZED (client should log in); authenticated but
 * wrong role -> 403 FORBIDDEN. requireRole() alone conflates both into
 * null, which several routes turned into a misleading 400.
 * Usage: const gate = await roleGate(req, ['ADMIN']); if (!gate.session) return gate.response
 */
export async function roleGate(
  req: Request,
  roles: string[],
): Promise<{ session: MockSession; response?: undefined } | { session?: undefined; response: NextResponse }> {
  const s = await getSession(req)
  if (!s) return { response: unauthorized('Authentication required') }
  if (!roles.includes(s.role)) return { response: forbidden('Access denied for this role') }
  return { session: s }
}

/**
 * Any-authenticated-role gate (audit item 23): no/invalid session ->
 * 401 UNAUTHORIZED, never 400/403. Use where every logged-in role may
 * proceed and ownership/role checks happen in the handler.
 * Usage: const gate = await sessionGate(req); if (!gate.session) return gate.response
 */
export async function sessionGate(
  req: Request,
): Promise<{ session: MockSession; response?: undefined } | { session?: undefined; response: NextResponse }> {
  const s = await getSession(req)
  if (!s) return { response: unauthorized('Authentication required') }
  return { session: s }
}
