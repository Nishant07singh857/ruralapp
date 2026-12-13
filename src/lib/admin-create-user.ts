// Admin-created IDs (papa: admin creates the ID for any role, hands over a
// temporary password, user must set their own on first login).
// Pure helpers + crypto only; routes enforce. The temporary password is
// generated here, bcrypt-hashed by the caller, returned ONCE in the admin
// create response, and never stored/logged/audited in plaintext.

import crypto from 'crypto'
import { ALL_ROLES, isAppRole, type AppRole } from '@/lib/role-home'

export const ADMIN_CREATABLE_ROLES = ALL_ROLES
export type AdminCreatableRole = AppRole

export function isAdminCreatableRole(role: unknown): role is AdminCreatableRole {
  return isAppRole(role)
}

/**
 * Who may create whom. SUPER_ADMIN may create any role. A plain ADMIN may
 * create every operational role but NOT another ADMIN/SUPER_ADMIN — minting
 * a fellow admin is a privilege-escalation surface reserved to SUPER_ADMIN
 * (same boundary as PATCH /admin/users role change).
 */
export function canAdminCreateRole(actorRole: string, targetRole: string): boolean {
  if (!isAdminCreatableRole(targetRole)) return false
  if (actorRole === 'SUPER_ADMIN') return true
  if (actorRole === 'ADMIN') return targetRole !== 'ADMIN' && targetRole !== 'SUPER_ADMIN'
  return false
}

// Unambiguous alphabets (no 0/O, 1/l/I) — the admin reads this aloud /
// writes it on paper for a rural user, so look-alikes cause lockouts.
const TEMP_UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ'
const TEMP_LOWER = 'abcdefghjkmnpqrstuvwxyz'
const TEMP_DIGITS = '23456789'
const TEMP_SYMBOLS = '@#%*+-=?'
const TEMP_ALL = TEMP_UPPER + TEMP_LOWER + TEMP_DIGITS + TEMP_SYMBOLS

function pick(chars: string): string {
  return chars[crypto.randomInt(chars.length)]
}

/** 16-char temporary password with every character class guaranteed. */
export function generateTemporaryPassword(length = 16): string {
  const size = Math.max(12, Math.min(64, Math.floor(length) || 16))
  const chars = [pick(TEMP_UPPER), pick(TEMP_LOWER), pick(TEMP_DIGITS), pick(TEMP_SYMBOLS)]
  while (chars.length < size) chars.push(pick(TEMP_ALL))
  // Fisher-Yates with crypto randomness so class positions are not fixed.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

export type NewPasswordVerdict = { ok: true } | { ok: false; code: string; message: string }

/**
 * Policy for the password the user sets to replace the temporary one
 * (also used for any voluntary change). Stricter than login's accept-any:
 * 8+ chars with a letter and a digit, and never equal to the current
 * (temporary) password — re-entering the temp password must not clear
 * the must-change gate.
 */
export function validateNewPassword(newPassword: string, currentPassword?: string): NewPasswordVerdict {
  if (!newPassword || newPassword.length < 8) {
    return { ok: false, code: 'PASSWORD_TOO_SHORT', message: 'New password must be at least 8 characters' }
  }
  if (newPassword.length > 256) {
    return { ok: false, code: 'PASSWORD_TOO_LONG', message: 'New password is too long' }
  }
  if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return { ok: false, code: 'PASSWORD_TOO_WEAK', message: 'New password must contain at least one letter and one number' }
  }
  if (currentPassword && newPassword === currentPassword) {
    return { ok: false, code: 'PASSWORD_UNCHANGED', message: 'New password must be different from the temporary password' }
  }
  return { ok: true }
}

/** Which profile row an admin-created ID needs so its panel opens. */
export type ProfileKind = 'patient' | 'doctor' | 'pharmacy' | 'lab' | 'delivery' | null

export function profileKindForRole(role: string): ProfileKind {
  switch (role) {
    case 'PATIENT':
    case 'FAMILY_MEMBER':
      return 'patient'
    case 'DOCTOR':
      return 'doctor'
    case 'PHARMACY_ADMIN':
      return 'pharmacy'
    case 'LAB_ADMIN':
      return 'lab'
    case 'DELIVERY_PARTNER':
      return 'delivery'
    default:
      // PHARMACIST / LAB_OPERATOR join an existing org; ASHA_WORKER,
      // SUPPORT_AGENT, ADMIN, SUPER_ADMIN need no profile row.
      return null
  }
}

// ---------------------------------------------------------------------------
// Must-change-password gate: while the flag is set, the session may ONLY
// change the password, log out, refresh, and read the universal-login
// shell data the UI needs to render the forced-change screen. Everything
// else is blocked server-side (proxy typed 403 from the JWT claim +
// getSession DB check), not just hidden in the UI.
// ---------------------------------------------------------------------------

const MUST_CHANGE_EXEMPT: { method: string; pattern: RegExp }[] = [
  { method: 'POST', pattern: /^\/api\/v1\/auth\/change-password\/?$/ },
  { method: 'POST', pattern: /^\/api\/v1\/auth\/logout\/?$/ },
  { method: 'POST', pattern: /^\/api\/v1\/auth\/refresh\/?$/ },
  { method: 'GET', pattern: /^\/api\/v1\/auth\/universal\/?$/ },
]

export function isMustChangePasswordExempt(method: string, pathname: string): boolean {
  return MUST_CHANGE_EXEMPT.some((e) => e.method === method && e.pattern.test(pathname))
}

export function mustChangePasswordBlocks(
  mustChangePassword: boolean | null | undefined,
  method: string,
  pathname: string,
): boolean {
  if (!mustChangePassword) return false
  // Only API routes are gated here; page/UI routing uses the flag in the
  // login + universal responses to show the forced-change screen.
  if (!pathname.startsWith('/api/')) return false
  return !isMustChangePasswordExempt(method, pathname)
}

export const MUST_CHANGE_PASSWORD_ERROR = {
  code: 'MUST_CHANGE_PASSWORD',
  message: 'Please set your own password before continuing.',
} as const
