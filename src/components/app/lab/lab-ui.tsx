'use client'

// Shared Clevaro presentation pieces for the lab screens (Wave 3).
// Presentation only — no data, state or API logic lives here.

import * as React from 'react'
import { ArrowUpRight, ShieldAlert } from 'lucide-react'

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
  'rounded-card border border-sw-hairline bg-sw-card p-5 text-sw-ink sm:p-6'

export const heroClass = 'rounded-sheet bg-sw-mint p-4 text-sw-ink sm:p-6'

export const inputClass =
  'min-h-14 w-full rounded-2xl border border-input bg-sw-card px-5 text-base text-sw-ink placeholder:text-sw-muted ' +
  focusRing

const labelClass = 'mb-1.5 block text-base font-bold text-sw-forest'

export const pillOutlineClass =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ' +
  focusRing

export const pillForestClass =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-sw-forest px-5 text-base font-bold text-sw-cream hover:bg-sw-forest-deep motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ' +
  focusRing

// StatusPill + RefreshPill: shared primitives (design/panel-primitives,
// audit A-27) — one tone map for every panel.
export { StatusPill } from '@/components/design/panel-primitives'
export { RefreshPill } from '@/components/app/common/refresh-pill'
export function LicenceAlert({ reason, detail }: { reason: string; detail: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-card border border-sw-hairline bg-sw-card p-5 text-sw-ink"
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </span>
      <p className="min-w-0 text-base leading-relaxed">
        <span className="font-bold text-sw-forest">{reason}</span>{' '}
        <span className="text-sw-muted">{detail}</span>
      </p>
    </div>
  )
}

/**
 * Tappable action count — the queue-first KPI. Big numeral, what to do
 * next, and the whole tile is the filter target (≥48px everywhere).
 */
export function ActionCountTile({
  value,
  label,
  hint,
  active,
  onClick,
}: {
  value: number
  label: string
  hint: string
  /** Set only when the tile toggles a filter (orders); omit for navigation. */
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group flex min-h-32 w-full flex-col rounded-card border p-4 text-start motion-safe:hover:-translate-y-0.5 motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] ${focusRing} ${
        active
          ? 'border-sw-forest bg-sw-forest text-sw-cream'
          : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'
      }`}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="text-[1.875rem] font-bold leading-none tracking-tight tabular-nums">{safeNum(value)}</span>
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest transition-transform motion-safe:group-hover:translate-x-0.5 rtl:motion-safe:group-hover:-translate-x-0.5"
        >
          <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
        </span>
      </span>
      <span
        className={`mt-2 text-base font-bold leading-snug ${
          active ? 'text-sw-cream' : 'text-sw-forest'
        }`}
      >
        {label}
      </span>
      <span
        className={`mt-0.5 text-sm leading-relaxed ${active ? 'text-sw-cream/85' : 'text-sw-muted'}`}
      >
        {hint}
      </span>
    </button>
  )
}

/** Labelled form field with the shared label treatment. */
export function Field({
  id,
  label,
  children,
  className,
}: {
  id: string
  label: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {children}
    </div>
  )
}

/** v6 micro-motion: gentle rise on mount, staggered by inline delay. */
export const riseClass =
  'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300'

export function riseStyle(index: number): React.CSSProperties {
  return { animationDelay: `${Math.min(index, 8) * 60}ms`, animationFillMode: 'backwards' }
}

type TFn = ((key: string, vars?: Record<string, string | number>) => string) & {
  plural: (key: string, count: number, vars?: Record<string, string | number>) => string
}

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
  const months = Math.round(days / 30)
  if (months < 12) return diffMin > 0 ? t('v6.doc.rel.inMonth', { n: months }) : t('v6.doc.rel.agoMonth', { n: months })
  const years = Math.round(days / 365)
  return diffMin > 0 ? t('v6.doc.rel.inYear', { n: years }) : t('v6.doc.rel.agoYear', { n: years })
}

/** Singular/plural for today's bookings ("1 booking today", not
 * "1 bookings today") via Intl.PluralRules (audit D-8); the legacy
 * 'lab.todayBookingsValueOne' key is the .one form. */
export function todayBookingsLabel(t: TFn, count: number): string {
  return t.plural('lab.todayBookingsValue', Math.max(0, safeNum(count)))
}

const LAB_PIPELINE = ['BOOKED', 'SAMPLE_COLLECTED', 'PROCESSING', 'REPORT_READY', 'DELIVERED'] as const

/**
 * Sample journey track — where this order sits in the pipeline, readable
 * at a glance and in words (never colour alone). Cancelled reads as a
 * stopped track, not a completed one.
 */
export function PipelineTrack({
  status,
  labelOf,
}: {
  status: string
  labelOf: (status: string) => string
}) {
  const cancelled = status === 'CANCELLED'
  const current = LAB_PIPELINE.indexOf(status as (typeof LAB_PIPELINE)[number])
  return (
    <div className="@container">
    <ol aria-label={labelOf(status)} className="flex items-start">
      {LAB_PIPELINE.map((step, i) => {
        const done = !cancelled && current > i
        const here = !cancelled && current === i
        return (
          <li key={step} className="relative flex min-w-0 flex-1 flex-col items-center text-center">
            {i > 0 ? (
              <span
                aria-hidden="true"
                className={`absolute end-1/2 top-[15px] h-1 w-full rounded-full ${done || here ? 'bg-sw-olive' : 'bg-sw-hairline'}`}
              />
            ) : null}
            <span
              aria-hidden="true"
              className={`relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold tabular-nums ${
                cancelled
                  ? 'bg-sw-sage text-sw-muted'
                  : here
                    ? 'bg-sw-lime text-sw-forest ring-4 ring-sw-mint motion-safe:animate-pulse'
                    : done
                      ? 'bg-sw-forest text-sw-lime'
                      : 'border border-sw-hairline bg-sw-card text-sw-muted'
              }`}
            >
              {done ? '✓' : cancelled ? '×' : i + 1}
            </span>
            <span
              className={`mt-2.5 hidden px-1.5 text-sm font-bold leading-snug whitespace-pre-line [overflow-wrap:break-word] @min-[440px]:block ${
                here ? 'text-sw-forest' : 'text-sw-muted'
              }`}
            >
              {labelOf(step)}
            </span>
          </li>
        )
      })}
    </ol>
    <p className="mt-2.5 text-center text-base font-bold leading-snug whitespace-pre-line text-sw-forest @min-[440px]:hidden">
      {labelOf(status)}
    </p>
    </div>
  )
}

/**
 * QA verdict stamp — PASS/FAIL as a big, unmistakable seal with the count.
 * Icon + word + count, never colour alone.
 */
export function VerdictStamp({
  verdict,
  count,
  label,
  sub,
}: {
  verdict: 'PASS' | 'FAIL'
  count: number
  label: string
  sub?: string
}) {
  const pass = verdict === 'PASS'
  return (
    <div
      className={`flex items-center gap-4 rounded-card border-2 p-5 ${
        pass ? 'border-sw-forest bg-sw-mint' : 'border-destructive bg-destructive/10'
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex size-16 shrink-0 -rotate-6 items-center justify-center rounded-full border-[3px] text-lg font-bold tracking-wide ${
          pass ? 'border-sw-forest text-sw-forest' : 'border-destructive text-destructive'
        }`}
      >
        {pass ? '✓' : '✕'}
      </span>
      <div className="min-w-0">
        <p className={`text-[2.125rem] font-bold leading-none tracking-[-0.02em] tabular-nums ${pass ? 'text-sw-forest' : 'text-destructive'}`}>
          {safeNum(count)}
        </p>
        <p className="mt-1 text-base font-bold text-sw-ink">{label}</p>
        {sub ? <p className="text-sm leading-relaxed text-sw-muted">{sub}</p> : null}
      </div>
    </div>
  )
}
