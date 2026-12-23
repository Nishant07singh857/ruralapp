'use client'

// Lang-aware date rendering for work panels (audit: 44 hardcoded
// 'en-IN' dates — Hindi/Assamese users got English month names).
// Reads the current language from the app store; components using
// useT() already re-render on language change, so these stay fresh.
import { useAppStore } from '@/store/app-store'
import { formatDate, formatDateTime, formatNumber } from '@/lib/i18n'

function lang(): string {
  return useAppStore.getState().lang
}

export function fmtDateTime(value: string | number | Date | null | undefined): string {
  if (value == null || value === '') return '—'
  const d = new Date(value)
  if (!Number.isFinite(d.getTime())) return '—'
  return formatDateTime(lang(), d)
}

export function fmtDate(value: string | number | Date | null | undefined): string {
  if (value == null || value === '') return '—'
  const d = new Date(value)
  if (!Number.isFinite(d.getTime())) return '—'
  return formatDate(lang(), d)
}

export function fmtTime(value: string | number | Date | null | undefined): string {
  if (value == null || value === '') return '—'
  const d = new Date(value)
  if (!Number.isFinite(d.getTime())) return '—'
  return formatDate(lang(), d, { hour: 'numeric', minute: '2-digit' })
}

export function fmtDayLabel(value: string | number | Date): string {
  const d = new Date(value)
  if (!Number.isFinite(d.getTime())) return '—'
  return formatDate(lang(), d, { weekday: 'short', day: 'numeric' })
}

/** Lang-aware count/number display (audit D-7): Indian grouping plus
 * the UI language's digits, instead of hardcoded toLocaleString('en-IN'). */
export function fmtNumber(value: number): string {
  return formatNumber(lang(), value)
}
