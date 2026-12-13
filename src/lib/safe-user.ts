// Safe projection of the User model for API responses.
// NEVER serialize the full user row: it contains passwordHash, otpHash,
// passwordResetToken, fcmToken, failedLoginAttempts and lockedUntil.
// Use `user: { select: safeUserSelect }` in Prisma includes instead of
// `user: true` (banned by scripts/check-no-user-true.mjs in CI).
export const safeUserSelect = {
  id: true,
  email: true,
  phone: true,
  name: true,
  role: true,
  preferredLanguage: true,
  avatarUrl: true,
  active: true,
  isVerified: true,
  mustChangePassword: true, // UI gate data: forced password-change screen
  createdAt: true,
  updatedAt: true,
} as const

// For public listings (e.g. approved doctors) — no contact details either.
export const publicUserSelect = {
  id: true,
  name: true,
  role: true,
  avatarUrl: true,
} as const

type UserLike = Record<string, unknown>

// Strip secret/internal fields from an already-fetched user object
// (login/session/profile responses that return the session user directly).
export function toSafeUser<T extends UserLike>(user: T) {
  const {
    passwordHash: _passwordHash,
    otpHash: _otpHash,
    otpExpiry: _otpExpiry,
    otpPurpose: _otpPurpose,
    passwordResetToken: _passwordResetToken,
    passwordResetExpiry: _passwordResetExpiry,
    fcmToken: _fcmToken,
    failedLoginAttempts: _failedLoginAttempts,
    lockedUntil: _lockedUntil,
    ...safe
  } = user
  return safe
}
