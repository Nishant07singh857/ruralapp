// Pure Indian mobile-number helpers. No I/O, no env — safe to unit-test
// and to import from client components if ever needed.

export interface NormalizedIndianPhone {
  /** E.164 form, e.g. +919876543210 */
  e164: string
  /** 10-digit national form as stored in User.phone, e.g. 9876543210 */
  national: string
  /** Country-code + national, the form MSG91 expects, e.g. 919876543210 */
  withCountryCode: string
  /** Safe for logs/UI: +91******3210 */
  masked: string
}

/**
 * Normalise an Indian mobile number from user input.
 * Accepts: 9876543210, 09876543210, 919876543210, +91 98765 43210,
 * with spaces / dashes / parentheses anywhere.
 * Returns null for anything that is not a plausible Indian mobile
 * (10 digits starting 6-9). Landlines and non-Indian numbers are rejected:
 * OTP/order messaging is India-only by product decision.
 */
export function normalizeIndianPhone(input: unknown): NormalizedIndianPhone | null {
  if (input === null || input === undefined) return null
  let digits = String(input).replace(/[\s\-()]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  if (!/^\d+$/.test(digits)) return null
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (!/^[6-9]\d{9}$/.test(digits)) return null
  return {
    e164: `+91${digits}`,
    national: digits,
    withCountryCode: `91${digits}`,
    masked: `+91******${digits.slice(-4)}`,
  }
}

export function isValidIndianMobile(input: unknown): boolean {
  return normalizeIndianPhone(input) !== null
}

/** All stored forms a phone may exist under in User.phone (legacy rows vary). */
export function phoneLookupVariants(input: unknown): string[] {
  const n = normalizeIndianPhone(input)
  if (!n) return []
  return [n.national, n.e164, n.withCountryCode, `0${n.national}`]
}
