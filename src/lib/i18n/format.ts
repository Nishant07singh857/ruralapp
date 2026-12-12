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
