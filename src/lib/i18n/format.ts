// Locale-aware formatting (10/10 languages phase).
// All number/date/currency rendering for patient surfaces should go
// through these Intl-backed helpers with the registry BCP-47 tag —
// never hand-rolled patterns or a hardcoded 'en-IN' (i18n engineer rule:
// format nothing by hand). Indian digit grouping (lakh/crore) comes free
// from the *-IN locales; Urdu renders with its own numerals/direction.

import { bcp47ForLang } from './registry'

export function formatNumber(lang: string, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(bcp47ForLang(lang), options).format(value)
}

export function formatCurrencyINR(lang: string, rupees: number): string {
  return new Intl.NumberFormat(bcp47ForLang(lang), {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees)
}

/**
 * Paise (the API/DB money unit) -> localized INR display. Whole rupees
 * show no decimals ("₹250"); paise remainder shows exactly two
 * ("₹250.50") — same display contract as the hand-rolled formatINR in
 * lib/money.ts, but digits/grouping follow the UI language (audit D-7).
 * Display only: never parse this back into money math.
 */
export function formatPaiseINR(lang: string, paise: bigint | number): string {
  const value = typeof paise === 'bigint' ? paise : BigInt(Math.trunc(paise))
  const negative = value < 0n
  const abs = negative ? -value : value
  const rupees = Number(abs / 100n)
  const remainder = Number(abs % 100n)
  const formatted = new Intl.NumberFormat(bcp47ForLang(lang), {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: remainder === 0 ? 0 : 2,
    maximumFractionDigits: remainder === 0 ? 0 : 2,
  }).format(rupees + remainder / 100)
  return negative ? `-${formatted}` : formatted
}

/**
 * CLDR plural category for a count in the UI language (audit D-8).
 * English/Hindi/Marathi/Bengali/Tamil distinguish one/other here;
 * languages with more categories (none of the 13 enabled need few/many
 * for integers today) still resolve through Intl, so adding a
 * `key.few`/`key.many` form later needs no code change.
 */
export function pluralCategory(lang: string, count: number): Intl.LDMLPluralRule {
  return new Intl.PluralRules(bcp47ForLang(lang)).select(count)
}

/** Pick the plural form for `count` from a {one, other, ...} map. */
export function pickPluralForm<T>(
  lang: string,
  count: number,
  forms: Partial<Record<Intl.LDMLPluralRule, T>> & { other: T },
): T {
  return forms[pluralCategory(lang, count)] ?? forms.other
}

export function formatDate(
  lang: string,
  date: Date | string | number,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' },
): string {
  return new Intl.DateTimeFormat(bcp47ForLang(lang), options).format(new Date(date))
}

export function formatDateTime(lang: string, date: Date | string | number): string {
  return new Intl.DateTimeFormat(bcp47ForLang(lang), {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(date))
}

export function formatRelativeTime(lang: string, date: Date | string | number, now = Date.now()): string {
  const diffMs = new Date(date).getTime() - now
  const rtf = new Intl.RelativeTimeFormat(bcp47ForLang(lang), { numeric: 'auto' })
  const minutes = Math.round(diffMs / 60_000)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  return rtf.format(Math.round(hours / 24), 'day')
}
