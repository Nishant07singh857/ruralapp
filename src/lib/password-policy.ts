// Unified password policy (audit C-H01): ONE rule for every path that
// SETS a password — patient registration, OTP-signup set-password,
// partner registration, change-password and reset. Minimum 8 chars with
// at least one letter and one digit (the former reset-only policy).
//
// Pure + dependency-free so client components import the exact same
// check the server enforces (server stays authoritative). Login is NOT
// gated by this: existing accounts with older/weaker passwords keep
// signing in; the policy only applies when a password is created or
// changed.

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 256

export type PasswordVerdict = { ok: true } | { ok: false; code: string; message: string }

export function validatePasswordPolicy(
  newPassword: string,
  currentPassword?: string,
): PasswordVerdict {
  if (!newPassword || newPassword.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, code: 'PASSWORD_TOO_SHORT', message: 'New password must be at least 8 characters' }
  }
  if (newPassword.length > PASSWORD_MAX_LENGTH) {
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

export function isPasswordPolicyOk(password: string): boolean {
  return validatePasswordPolicy(password).ok
}
