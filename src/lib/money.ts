// Money helpers — the single money unit across the app and DB is PAISE
// (INR minor unit, BigInt columns; 100 paise = ₹1). See docs/DATABASE.md.
// Pure functions, no dependencies. These are the only exports of this module.

function groupIndian(digits: string): string {
  // Indian digit grouping: last 3 digits, then groups of 2 (1,23,45,678).
  if (digits.length <= 3) return digits
  const last3 = digits.slice(-3)
  let rest = digits.slice(0, -3)
  const parts: string[] = []
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) parts.unshift(rest)
  return [...parts, last3].join(',')
}

/**
 * Format paise as INR with Indian grouping, e.g. 123456789n -> "₹12,34,567.89",
 * 50000n -> "₹500" (2 decimals only when there is a paise remainder).
 * Negative amounts render as "-₹1,234.50". BigInt-safe (no Number conversion).
 */
export function formatINR(paise: bigint | number): string {
  const value = typeof paise === 'bigint' ? paise : BigInt(Number.isFinite(paise) ? Math.trunc(paise) : 0)
  const negative = value < 0n
  const abs = negative ? -value : value
  const rupees = abs / 100n
  const remainder = abs % 100n
  const grouped = groupIndian(rupees.toString())
  const decimals = remainder === 0n ? '' : `.${remainder.toString().padStart(2, '0')}`
  return `${negative ? '-' : ''}₹${grouped}${decimals}`
}

/**
 * Convert a rupee amount (may be fractional, e.g. 499.5) to paise.
 * Rounds to the nearest paise, halves away from zero. Throws on non-finite input.
 */
export function toPaise(rupees: number): bigint {
  if (!Number.isFinite(rupees)) throw new RangeError(`toPaise: non-finite rupees: ${rupees}`)
  const scaled = rupees * 100
  return BigInt(Math.sign(scaled) * Math.round(Math.abs(scaled)))
}

/** Convert paise to a rupee Number for display/legacy APIs (may be fractional). */
export function paiseToRupees(paise: bigint | number): number {
  return Number(paise) / 100
}

/**
 * Sum paise values exactly as BigInt. Number inputs must be integers
 * (a fractional number throws, rather than silently truncating money).
 */
export function sumPaise(values: Array<bigint | number>): bigint {
  let total = 0n
  for (const v of values) total += typeof v === 'bigint' ? v : BigInt(v)
  return total
}

/**
 * `percent`% of a paise amount, integer-exact: percent is first rounded to
 * basis points (nearest 0.01%, so 2.5 -> 250bp), then
 * paise * bp / 10000 is computed in BigInt and rounded to the nearest paise,
 * halves away from zero. E.g. percentOfPaise(10000n, 5) === 500n.
 */
export function percentOfPaise(paise: bigint, percent: number): bigint {
  if (!Number.isFinite(percent)) throw new RangeError(`percentOfPaise: non-finite percent: ${percent}`)
  const basisPoints = BigInt(Math.sign(percent) * Math.round(Math.abs(percent) * 100))
  const numerator = paise * basisPoints // paise * bp; divide by 10000 below
  const denominator = 10000n
  const quotient = numerator / denominator // truncates toward zero
  const remainder = numerator % denominator
  const absRemainder = remainder < 0n ? -remainder : remainder
  if (absRemainder * 2n >= denominator) {
    return quotient + (numerator < 0n ? -1n : 1n)
  }
  return quotient
}
