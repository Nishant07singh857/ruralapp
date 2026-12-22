// Shared form validation for work panels (deep-audit 21 Dec 2026).
// Rule that runs through every helper: an EMPTY field is never zero.
// Number('') === 0 silently created ₹0 lab tests and 0°C cold-chain
// records; these parsers return null for blank/garbage instead.

/** Parse a required positive amount in rupees. Blank/0/negative/over-max -> null. */
export function parsePositiveRupees(input: string, maxRupees = 1_000_000): number | null {
  const s = input.trim()
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n) || n <= 0 || n > maxRupees) return null
  return n
}

/** Parse an optional non-negative amount; blank means "not set" (null), garbage is 'invalid'. */
export function parseOptionalRupees(input: string, maxRupees = 1_000_000): number | null | 'invalid' {
  const s = input.trim()
  if (!s) return null
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return 'invalid'
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0 || n > maxRupees) return 'invalid'
  return n
}

/** Cold-chain temperature: blank is NOT 0°C. Plausible parcel range only. */
export function parseTemperatureC(input: string): number | null {
  const s = input.trim()
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < -30 || n > 50) return null
  return n
}

/** Integer in [min,max]; blank/garbage -> null. */
export function parseIntInRange(input: string, min: number, max: number): number | null {
  const s = input.trim()
  if (!s || !/^-?\d+$/.test(s)) return null
  const n = Number(s)
  if (!Number.isInteger(n) || n < min || n > max) return null
  return n
}

export interface CouponFormLike {
  code: string
  type: string
  value: string
  maxDiscount: string
  minOrder: string
  validFrom: string
  validUntil: string
  usageLimit: string
  perUserLimit: string
  pharmacyId: string
}

/**
 * Coupon validation (audit P0: 500% off, negative, past expiry all saved).
 * Returns an error code the UI maps to a message, or null when valid.
 * `now` injectable for tests. Dates are yyyy-mm-dd local dates.
 */
export function validateCouponForm(
  f: CouponFormLike,
  now: Date = new Date(),
): string | null {
  if (!f.code.trim()) return 'code'
  if (f.type === 'PERCENTAGE') {
    const v = Number(f.value)
    if (!f.value.trim() || !Number.isFinite(v) || v <= 0 || v > 100) return 'value'
  } else if (f.type === 'FLAT') {
    if (parsePositiveRupees(f.value) == null) return 'value'
  }
  const maxD = parseOptionalRupees(f.maxDiscount)
  if (maxD === 'invalid' || maxD === 0) return 'maxDiscount'
  const minO = parseOptionalRupees(f.minOrder)
  if (minO === 'invalid') return 'minOrder'
  const usage = parseIntInRange(f.usageLimit, 1, 1_000_000)
  if (usage == null) return 'usageLimit'
  const perUser = parseIntInRange(f.perUserLimit, 1, 1_000_000)
  if (perUser == null || perUser > usage) return 'perUserLimit'
  if (f.validFrom && f.validUntil && f.validUntil < f.validFrom) return 'dates'
  if (f.validUntil) {
    // validUntil is a local calendar day; it must not already be over.
    const end = new Date(`${f.validUntil}T23:59:59`)
    if (!Number.isFinite(end.getTime()) || end.getTime() < now.getTime()) return 'dates'
  }
  if (f.pharmacyId.trim() && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(f.pharmacyId.trim())) {
    return 'pharmacyId'
  }
  return null
}

/**
 * Licence approval blockers (audit P0: expired/no-document/no-number
 * licences approved in one tap). Empty array = safe to approve.
 */
export function licenceApproveBlockers(l: {
  licenceNumber?: string | null
  documentUrl?: string | null
  expiresAt?: string | null
  expiryDate?: string | null
}, now: Date = new Date()): string[] {
  const blockers: string[] = []
  if (!l.licenceNumber?.trim()) blockers.push('number')
  if (!l.documentUrl?.trim()) blockers.push('document')
  const expiry = l.expiresAt ?? l.expiryDate
  if (!expiry) blockers.push('expiryMissing')
  else {
    const d = new Date(expiry)
    if (!Number.isFinite(d.getTime())) blockers.push('expiryMissing')
    else if (d.getTime() < now.getTime()) blockers.push('expired')
  }
  return blockers
}

/** Upload guard: real type + size check (accept attr is only a hint). */
export function fileProblem(
  file: { size: number; type: string; name: string },
  opts: { maxBytes?: number; kinds?: ('pdf' | 'image')[] } = {},
): 'size' | 'type' | null {
  const max = opts.maxBytes ?? 10 * 1024 * 1024
  if (file.size <= 0 || file.size > max) return 'size'
  const kinds = opts.kinds ?? ['pdf', 'image']
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
  // SVG is scriptable — never accept it as a "photo".
  const isImage = /^image\/(png|jpe?g|webp|gif|heic|heif)$/i.test(file.type)
  if (kinds.includes('pdf') && isPdf) return null
  if (kinds.includes('image') && isImage) return null
  return 'type'
}

/** Indian mobile: 10 digits starting 6-9, optional +91/0 prefix. */
export function isValidIndianMobile(input: string): boolean {
  const digits = input.replace(/[\s()-]/g, '').replace(/^\+91/, '').replace(/^0(?=\d{10}$)/, '')
  return /^[6-9]\d{9}$/.test(digits)
}

export function isValidPincode(input: string): boolean {
  return /^[1-9]\d{5}$/.test(input.trim())
}
