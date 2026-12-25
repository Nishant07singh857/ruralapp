'use client'

import * as React from 'react'
import { ArrowRight, Search, X } from 'lucide-react'
import { PageHead as SharedPageHead } from '@/components/design/panel-primitives'
import { Input } from '@/components/ui/input'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'

/**
 * Wave 3 doctor-side presentation helpers (Clevaro system, same pattern
 * as patient/home.tsx). Presentation only — no data, no handlers beyond
 * the callbacks callers pass in.
 */

/** Synchronous in-flight guard (pharmacy standard): disabled={busy}
 *  alone lets two same-tick taps both fire before React re-renders.
 *  acquire() flips a ref immediately; keyed per row/action. */
export function useInFlightGuard() {
  const held = React.useRef<Set<string>>(new Set())
  return React.useMemo(() => ({
    acquire(key = 'default'): boolean {
      if (held.current.has(key)) return false
      held.current.add(key)
      return true
    },
    release(key = 'default') { held.current.delete(key) },
  }), [])
}

/** Partial-data guard: API numbers can arrive null/string/NaN. */
export function safeNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}

interface DraftEnvelope<T> { savedAt: number; data: T }
/** Form draft autosave (pharmacy standard). Never store OTPs/secrets. */
export function savePanelDraft<T>(prefix: string, key: string, data: T) {
  try {
    const envelope: DraftEnvelope<T> = { savedAt: Date.now(), data }
    window.localStorage.setItem(prefix + key, JSON.stringify(envelope))
  } catch { /* quota/private mode: best-effort */ }
}
export function loadPanelDraft<T>(prefix: string, key: string, maxAgeMs: number): T | null {
  try {
    const raw = window.localStorage.getItem(prefix + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DraftEnvelope<T>
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > maxAgeMs) {
      window.localStorage.removeItem(prefix + key)
      return null
    }
    return parsed.data
  } catch { return null }
}
export function clearPanelDraft(prefix: string, key: string) {
  try { window.localStorage.removeItem(prefix + key) } catch { /* ignore */ }
}

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

export const cardClass =
  'rounded-card border border-sw-hairline bg-sw-card p-[18px] sm:p-5'

/** Secondary pill action (48px). Primary actions use ArrowButton (56px). */
export const pillButtonClass = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 ${focusRing}`

export function initials(name: string | null | undefined) {
  return String(name ?? '')
    .trim()
    .split(/\s+/)
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

// PageHead + RefreshPill: shared primitives (design/panel-primitives,
// audit A-27); doctor variant keeps the lime-underline accent.
export function PageHead(props: {
  eyebrow: string
  title: React.ReactNode
  accent?: string
  sub?: React.ReactNode
  children?: React.ReactNode
}) {
  return <SharedPageHead variant="doctor" {...props} />
}

export { RefreshPill } from '@/components/app/common/refresh-pill'
export function SectionHead({
  title,
  caption,
  onViewAll,
  viewAllLabel,
}: {
  title: string
  caption?: string
  onViewAll?: () => void
  viewAllLabel?: string
}) {
  return (
    <div className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">{title}</h2>
        {caption ? <p className="mt-1 text-base text-sw-muted">{caption}</p> : null}
      </div>
      {onViewAll && viewAllLabel ? (
        <button
          type="button"
          onClick={onViewAll}
          className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold text-sw-forest hover:bg-sw-sage transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.99] ${focusRing}`}
        >
          {viewAllLabel}
          <ArrowRight className="size-5 rtl:-scale-x-100" aria-hidden />
        </button>
      ) : null}
    </div>
  )
}

// StatusPill: shared primitive (design/panel-primitives, audit A-27).
export { StatusPill } from '@/components/design/panel-primitives'
/** Pill search field (56px input, icon at inline-start, RTL-safe). */
export function SearchField({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = '',
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel: string
  className?: string
}) {
  const t = useT()
  return (
    <div className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute start-5 top-1/2 size-5 -translate-y-1/2 text-sw-olive"
        aria-hidden
      />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        className="ps-12 pe-14"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('v6.doc.common.clearSearch')}
          className="absolute end-1 top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-sw-muted hover:bg-sw-sage hover:text-sw-forest focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          <X className="size-5" aria-hidden />
        </button>
      ) : null}
    </div>
  )
}

interface LedgerRxItem {
  id?: string
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

/**
 * Prescription items as a responsive ledger — replaces the old
 * horizontal-scroll table. Phone: stacked rows with labelled meta.
 * Tablet/laptop: aligned columns under a hairline header.
 */
export function RxItemsLedger({
  items: rawItems,
  labels,
}: {
  items: LedgerRxItem[]
  labels: {
    medicine: string
    dosage: string
    frequency?: string
    duration: string
    qty: string
  }
}) {
  const items = (rawItems ?? []).filter(Boolean)
  const cols = labels.frequency
    ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'
    : 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'
  return (
    <div className="overflow-hidden rounded-card border border-sw-hairline">
      <div
        aria-hidden
        className={`hidden gap-4 border-b border-sw-hairline bg-sw-sage px-4 py-2.5 text-sm font-bold text-sw-muted md:grid ${cols}`}
      >
        <span>{labels.medicine}</span>
        <span>{labels.dosage}</span>
        {labels.frequency ? <span>{labels.frequency}</span> : null}
        <span>{labels.duration}</span>
        <span className="text-end">{labels.qty}</span>
      </div>
      <ul className="divide-y divide-sw-hairline">
        {items.map((it, i) => (
          <li key={it.id || i} className={`grid gap-x-4 gap-y-2 px-4 py-3 md:items-start ${cols}`}>
            <div className="flex min-w-0 items-start justify-between gap-3 md:block">
              <div className="min-w-0">
                <p className="text-base font-semibold break-words text-sw-forest">
                  {it.medicineName || '—'}
                </p>
                {it.strength ? <p className="text-sm text-sw-muted">{it.strength}</p> : null}
                {it.instructions ? (
                  <p className="mt-0.5 text-sm text-sw-muted">{it.instructions}</p>
                ) : null}
              </div>
              <span className="shrink-0 rounded-full bg-sw-sage px-3 py-1 text-sm font-bold text-sw-forest tabular-nums md:hidden">
                {labels.qty} {Number.isFinite(Number(it.quantity)) && it.quantity != null ? it.quantity : '—'}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 md:contents">
              <div className="min-w-0">
                <dt className="text-sm text-sw-muted md:sr-only">{labels.dosage}</dt>
                <dd className="text-base break-words text-sw-ink">{it.dosage || '—'}</dd>
              </div>
              {labels.frequency ? (
                <div className="min-w-0">
                  <dt className="text-sm text-sw-muted md:sr-only">{labels.frequency}</dt>
                  <dd className="text-base break-words text-sw-ink">{it.frequency || '—'}</dd>
                </div>
              ) : null}
              <div className="min-w-0">
                <dt className="text-sm text-sw-muted md:sr-only">{labels.duration}</dt>
                <dd className="text-base break-words text-sw-ink">{it.duration || '—'}</dd>
              </div>
            </dl>
            <span className="hidden text-end text-base font-semibold text-sw-forest tabular-nums md:block">
              {Number.isFinite(Number(it.quantity)) && it.quantity != null ? it.quantity : '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** v6 micro-motion: gentle rise on mount, staggered by inline delay. */
export const riseClass =
  'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300'

export function riseStyle(index: number): React.CSSProperties {
  return { animationDelay: `${Math.min(index, 8) * 60}ms`, animationFillMode: 'backwards' }
}

type TFn = (key: string, vars?: Record<string, string | number>) => string

/** Human relative time from a real timestamp — never invented. */
export function relTimeLabel(iso: string, t: TFn): string {
  const at = +new Date(iso)
  if (!Number.isFinite(at)) return '—'
  const diffMin = Math.round((at - Date.now()) / 60000)
  const abs = Math.abs(diffMin)
  if (abs < 2) return t('v6.doc.rel.now')
  if (abs < 60) return diffMin > 0 ? t('v6.doc.rel.inMin', { n: abs }) : t('v6.doc.rel.agoMin', { n: abs })
  const hours = Math.round(abs / 60)
  if (hours < 24) return diffMin > 0 ? t('v6.doc.rel.inHour', { n: hours }) : t('v6.doc.rel.agoHour', { n: hours })
  const days = Math.round(hours / 24)
  if (days < 30) return diffMin > 0 ? t('v6.doc.rel.inDay', { n: days }) : t('v6.doc.rel.agoDay', { n: days })
  // "704d ago" reads broken; step up to months, then years.
  const months = Math.round(days / 30)
  if (months < 12) return diffMin > 0 ? t('v6.doc.rel.inMonth', { n: months }) : t('v6.doc.rel.agoMonth', { n: months })
  const years = Math.round(days / 365)
  return diffMin > 0 ? t('v6.doc.rel.inYear', { n: years }) : t('v6.doc.rel.agoYear', { n: years })
}


/** Date locale follows the app language (Hindi mode = Hindi month names). */
export function dateLocale(): string {
  try {
    const lang = (useAppStore.getState() as any)?.lang as string | undefined
    return lang && lang !== 'en' ? `${lang}-IN` : 'en-IN'
  } catch { return 'en-IN' }
}
export function fmtTime(iso: string | Date): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' })
    : '—'
}

/** India-format date ("15 Jan 2025") — never the US 1/15/2025 form. */
export function fmtDate(iso: string | Date): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
    : '—'
}

/** India-format date + time, no seconds. */
export function fmtDateTime(iso: string | Date): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '—'
}

/** Last-7-days real series (oldest → today) for sparklines. */
export function last7Days<T>(rows: T[], dateOf: (row: T) => string, valueOf: (row: T) => number): number[] {
  const out = new Array(7).fill(0) as number[]
  const start = new Date(); start.setHours(0, 0, 0, 0)
  for (const row of rows ?? []) {
    const d = new Date(dateOf(row)); d.setHours(0, 0, 0, 0)
    const idx = 6 - Math.round((+start - +d) / 86400000)
    if (idx >= 0 && idx < 7) out[idx] += safeNum(valueOf(row))
  }
  return out
}

interface PaperRxItem {
  medicineName: string
  strength?: string | null
  dosage?: string | null
  frequency?: string | null
  duration?: string | null
  quantity?: number | null
  instructions?: string | null
}

/**
 * The prescription exactly as the patient sees it — a real paper slip:
 * forest letterhead, perforated edge, ruled medicine lines, signature.
 * Presentation only; every line comes from the caller's real form/data.
 */
export function PrescriptionPaper({
  doctorName,
  doctorSub,
  patientName,
  patientSub,
  dateLabel,
  items,
  notes,
  labels,
  emptyLine,
}: {
  doctorName: string
  doctorSub?: string
  patientName: string
  patientSub?: string
  dateLabel: string
  items: PaperRxItem[]
  notes?: string
  labels: { patient: string; date: string; qty: string; notes: string; signature: string }
  emptyLine: string
}) {
  const shown = (items ?? []).filter((it) => it?.medicineName?.trim())
  return (
    <article className="overflow-hidden rounded-card border border-sw-hairline bg-sw-card shadow-[0_24px_48px_-24px_rgb(11_61_42/0.35)]">
      <div className="bg-sw-forest px-5 py-4 text-sw-cream sm:px-6">
        <p className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-lg font-bold tracking-[-0.01em]">{doctorName}</span>
          <span aria-hidden className="shrink-0 text-[1.625rem] font-bold leading-none text-sw-lime">℞</span>
        </p>
        {doctorSub ? <p className="mt-0.5 truncate text-sm text-sw-cream">{doctorSub}</p> : null}
      </div>
      <div aria-hidden className="h-2 bg-[radial-gradient(circle_at_6px_0,transparent_5px,var(--sw-card)_5.5px)] bg-[length:16px_8px]" />
      <div className="px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
        <dl className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-dashed border-sw-hairline pb-3">
          <div className="min-w-0">
            <dt className="text-sm font-bold text-sw-muted">{labels.patient}</dt>
            <dd className="truncate text-lg font-bold text-sw-forest">{patientName || '—'}</dd>
            {patientSub ? <dd className="text-sm font-semibold text-sw-muted">{patientSub}</dd> : null}
          </div>
          <div className="text-end">
            <dt className="text-sm font-bold text-sw-muted">{labels.date}</dt>
            <dd className="text-base font-semibold tabular-nums text-sw-ink">{dateLabel}</dd>
          </div>
        </dl>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-base leading-relaxed text-sw-muted">{emptyLine}</p>
        ) : (
          <ol className="divide-y divide-dashed divide-sw-hairline">
            {shown.map((it, i) => (
              <li key={i} className="flex gap-3 py-3">
                <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sm font-bold tabular-nums text-sw-forest">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-base font-bold text-sw-forest">
                    {it.medicineName}
                    {it.strength ? <span className="font-semibold text-sw-muted"> · {it.strength}</span> : null}
                  </p>
                  <p className="mt-0.5 break-words text-base leading-relaxed text-sw-ink">
                    {[it.dosage, it.frequency, it.duration, it.instructions].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                {Number.isFinite(Number(it.quantity)) && Number(it.quantity) > 0 ? (
                  <span className="shrink-0 rounded-full bg-sw-sage px-3 py-1 text-sm font-bold tabular-nums text-sw-forest">
                    {labels.qty} {it.quantity}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {notes ? (
          <p className="mt-2 rounded-card bg-sw-sage px-4 py-3 text-base leading-relaxed text-sw-ink">
            <span className="font-bold text-sw-forest">{labels.notes}: </span>
            {notes}
          </p>
        ) : null}
        <div className="mt-6 flex items-end justify-between gap-4">
          <span aria-hidden className="h-px flex-1 bg-sw-hairline" />
          <p className="shrink-0 text-end">
            <span className="block text-base font-bold text-sw-forest">{doctorName}</span>
            <span className="block text-sm font-semibold text-sw-muted">{labels.signature}</span>
          </p>
        </div>
      </div>
    </article>
  )
}
