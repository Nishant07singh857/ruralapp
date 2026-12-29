'use client'

/**
 * Patient v6 presentation kit — shared focal/row/stat primitives so every
 * screen speaks one rich language instead of stacked white cards.
 * Presentation only: no data fetching, no logic, strings arrive translated.
 * New design-system components are wrapped here so their exact APIs are
 * touched in exactly one patient file.
 */
import * as React from 'react'
import { ArrowRight, ArrowUpRight, ChevronRight } from 'lucide-react'
import { Eyebrow } from '@/components/design/eyebrow'
import { PageHead as SharedPageHead } from '@/components/design/panel-primitives'
import { EmptyArt } from '@/components/design/empty-art'
import { Segmented } from '@/components/design/segmented'
import { Timeline } from '@/components/design/timeline'
import { ProgressRing } from '@/components/design/progress-ring'
import { StatHero } from '@/components/design/stat-hero'
import { ActivityFeed } from '@/components/design/activity-feed'
import { RichRow } from '@/components/design/rich-row'
import { SectionCard } from '@/components/design/section-card'
import { Sparkline } from '@/components/design/sparkline'
import { useAppStore } from '@/store/app-store'
import { formatDate, formatDateTime } from '@/lib/i18n/format'

export { EmptyArt, Segmented, Timeline, ProgressRing, StatHero, ActivityFeed, RichRow, SectionCard, Sparkline }

/** Translated status label; an unknown status humanises instead of
 *  leaking the raw i18n key (t() returns the key itself when missing,
 *  so `t(key) || status` never fell back). */
export function statusLabel(
  t: (key: string) => string,
  prefix: string,
  status: string,
): string {
  const key = `${prefix}.${status}`
  const label = t(key)
  return label === key ? status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : label
}

/** Locale-aware date for patient surfaces (never US-style 12/17/2026):
 *  reads the active language from the store, formats via Intl. */
export function fmtDate(date: Date | string | number): string {
  return formatDate(useAppStore.getState().lang, date)
}
export function fmtDateTime(date: Date | string | number): string {
  return formatDateTime(useAppStore.getState().lang, date)
}

/** Rise-in wrapper; stagger via delay ms. */
export function Rise({
  delay = 0,
  className,
  children,
}: {
  delay?: number
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={`p-rise ${className ?? ''}`} style={{ '--d': `${delay}ms` } as React.CSSProperties}>
      {children}
    </div>
  )
}

// ScreenHead: shared PageHead primitive, patient variant
// (design/panel-primitives, audit A-27). Rise-in preserved.
export function ScreenHead(props: {
  eyebrow?: string
  title: React.ReactNode
  accent?: string
  sub?: string
  action?: React.ReactNode
}) {
  const { action, ...rest } = props
  return <SharedPageHead variant="patient" className="p-rise" actions={action} {...rest} />
}
/** Forest focal band — the one hero surface per screen. */
export function FocalBand({
  eyebrow,
  title,
  sub,
  action,
  children,
  delay = 0,
}: {
  eyebrow?: string
  title?: React.ReactNode
  sub?: string
  action?: React.ReactNode
  children?: React.ReactNode
  delay?: number
}) {
  return (
    <section className="p-focal p-rise p-6 sm:p-8" style={{ '--d': `${delay}ms` } as React.CSSProperties}>
      {eyebrow ? <Eyebrow tone="lime">{eyebrow}</Eyebrow> : null}
      {title ? (
        <p className="mt-3 max-w-xl text-[1.65rem] leading-[1.18] font-semibold tracking-tight text-balance sm:text-[2rem]">
          {title}
        </p>
      ) : null}
      {sub ? <p className="mt-2 max-w-xl text-base leading-relaxed text-sw-cream/85">{sub}</p> : null}
      {children}
      {action ? <div className="mt-6">{action}</div> : null}
    </section>
  )
}

/** Frosted stat chip inside a focal band — real numbers only. */
export function FocalStat({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode
  label: string
  value: React.ReactNode
}) {
  return (
    <div className="p-glass min-w-0 px-4 py-3">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-sw-cream/90">
        {icon}
        <span className="min-w-0 break-words">{label}</span>
      </p>
      <p className="mt-0.5 break-words text-xl font-semibold tabular-nums text-sw-cream">{value}</p>
    </div>
  )
}

const DISC_TONES = ['p-disc-mint', 'p-disc-lime', 'p-disc-sage', 'p-disc-forest'] as const

export function initialsOf(name?: string | null): string {
  if (!name) return 'S'
  return (
    name
      .replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, '')
      .split(/\s+/)
      .map((n) => n[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'S'
  )
}

/** Deterministic palette disc for a person/place — no rainbow avatars. */
export function AvatarDisc({
  name,
  size = 'size-12',
  className = '',
}: {
  name?: string | null
  size?: string
  className?: string
}) {
  const seed = (name ?? 'S').split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  return (
    <span aria-hidden className={`p-disc ${DISC_TONES[seed % DISC_TONES.length]} ${size} text-base ${className}`}>
      {initialsOf(name)}
    </span>
  )
}

/** Section title row with optional view-all pill. */
export function SectionTitle({
  title,
  caption,
  actionLabel,
  onAction,
}: {
  title: string
  caption?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-sw-forest sm:text-2xl">{title}</h2>
        {caption ? <p className="mt-1 text-base text-sw-muted">{caption}</p> : null}
      </div>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="p-press inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none"
        >
          {actionLabel}
          <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
        </button>
      ) : null}
    </div>
  )
}

/** Quick-action tile with life: disc, copy, sliding arrow chip. */
export function QuickTile({
  icon: Icon,
  title,
  desc,
  onClick,
  badge,
  compact = false,
}: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  desc?: string
  onClick: () => void
  badge?: string
  compact?: boolean
}) {
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="p-card p-row p-press group flex min-h-[7rem] w-full flex-col items-start gap-2.5 p-3.5 text-start focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none sm:p-4"
      >
        <span className="p-disc p-disc-mint size-11">
          <Icon className="h-6 w-6" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-base leading-snug font-semibold text-sw-forest">{title}</span>
          {desc ? <span className="mt-0.5 line-clamp-2 block text-sm leading-snug text-sw-muted">{desc}</span> : null}
        </span>
      </button>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="p-card p-row p-press group flex min-h-[5.5rem] w-full items-center gap-4 p-4 text-start focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none sm:p-5"
    >
      <span className="p-disc p-disc-mint size-14">
        <Icon className="h-7 w-7" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-lg leading-snug font-semibold text-sw-forest">{title}</span>
          {badge ? (
            <span className="rounded-full bg-sw-lime px-2.5 py-0.5 text-sm font-bold text-sw-forest">{badge}</span>
          ) : null}
        </span>
        {desc ? <span className="mt-0.5 line-clamp-2 block text-base text-sw-muted">{desc}</span> : null}
      </span>
      <span
        aria-hidden
        className="p-chev flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest group-hover:bg-sw-lime"
      >
        <ArrowUpRight className="h-5 w-5 rtl:-scale-x-100" />
      </span>
    </button>
  )
}

/** Rich list row (local fallback shape mirrors design RichRow usage). */
export function RowShell({
  leading,
  title,
  sub,
  meta,
  right,
  onClick,
  chevron = true,
}: {
  leading?: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  meta?: React.ReactNode
  right?: React.ReactNode
  onClick?: () => void
  chevron?: boolean
}) {
  const inner = (
    <>
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg leading-snug font-semibold text-sw-forest">{title}</span>
        {sub ? <span className="mt-0.5 line-clamp-2 block text-base text-sw-muted">{sub}</span> : null}
        {meta ? <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-sw-muted">{meta}</span> : null}
      </span>
      {right}
      {chevron && onClick ? (
        <ChevronRight className="p-chev h-6 w-6 shrink-0 text-sw-muted rtl:-scale-x-100" aria-hidden />
      ) : null}
    </>
  )
  const cls =
    'p-row flex w-full items-center gap-4 rounded-card px-4 py-4 text-start sm:px-5'
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${cls} p-press focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none`}
      >
        {inner}
      </button>
    )
  }
  return <div className={cls}>{inner}</div>
}

/** Divided rich-row list inside one card — Airbnb/CRED list language. */
export function RowList({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`p-card divide-y divide-sw-hairline overflow-hidden p-1.5 ${className}`}>{children}</div>
  )
}

/** Journey progress (cart → checkout → done etc.), labels from caller. */
export function StepJourney({
  steps,
  current,
}: {
  steps: string[]
  current: number
}) {
  return (
    <ol className="flex items-center gap-2" aria-label={steps[Math.min(Math.max(current, 0), steps.length - 1)]}>
      {steps.map((label, i) => {
        const done = i < current
        const active = i === current
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2 last:flex-none">
            <span
              aria-current={active ? 'step' : undefined}
              className={`inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full px-3.5 text-base font-semibold whitespace-nowrap ${
                active
                  ? 'bg-sw-forest text-sw-cream'
                  : done
                    ? 'bg-sw-lime text-sw-forest'
                    : 'bg-sw-sage text-sw-muted'
              }`}
            >
              <span
                aria-hidden
                className={`flex size-6 items-center justify-center rounded-full text-sm font-bold ${
                  active ? 'bg-sw-lime text-sw-forest' : done ? 'bg-sw-forest text-sw-lime' : 'bg-sw-card text-sw-muted'
                }`}
              >
                {i + 1}
              </span>
              <span className={active ? '' : 'hidden min-[520px]:inline'}>{label}</span>
            </span>
            {i < steps.length - 1 ? (
              <span aria-hidden className={`h-1 min-w-3 flex-1 rounded-full ${done ? 'bg-sw-olive' : 'bg-sw-sage'}`} />
            ) : null}
          </li>
        )
      })}
    </ol>
  )
}

/** Real-value progress bar with label row. */
export function ProgressLine({
  label,
  valueLabel,
  percent,
}: {
  label: string
  valueLabel?: string
  percent: number
}) {
  const pct = Math.max(0, Math.min(100, safeNumber(percent)))
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-base font-semibold text-sw-forest">{label}</p>
        {valueLabel ? <p className="text-base font-semibold tabular-nums text-sw-olive">{valueLabel}</p> : null}
      </div>
      <div className="p-track mt-2" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** Meta pill (distance / time / fee facts). */
export function MetaPill({
  icon,
  children,
  tone = 'sage',
}: {
  icon?: React.ReactNode
  children: React.ReactNode
  tone?: 'sage' | 'lime' | 'mint' | 'white'
}) {
  const tones = {
    sage: 'bg-sw-sage text-sw-forest',
    lime: 'bg-sw-lime text-sw-forest',
    mint: 'bg-sw-mint text-sw-forest',
    white: 'border border-sw-hairline bg-sw-card text-sw-forest',
  } as const
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold ${tones[tone]}`}>
      {icon}
      {children}
    </span>
  )
}

/* ---- Shared panel-deficiency helpers (2026-12-25 audit) -------------
   One implementation for every patient view: synchronous in-flight
   guard (busy state alone lets a fast double-tap fire twice before
   React re-renders the disabled button), partial-data guards (a
   missing rating/price/array from the API must never crash or print
   NaN), i18n fallback for keys not yet in the packs, and honest
   count + load-more for capped lists. */

/** Pure guard core (unit-testable without React). */
export function createInFlightGuard() {
  const active = new Set<string>()
  const order: string[] = []
  return {
    /** True when the caller may proceed; false = already in flight. */
    tryStart(key = 'default'): boolean {
      if (active.has(key)) return false
      active.add(key)
      order.push(key)
      return true
    },
    end(key?: string): void {
      const k = key ?? order[order.length - 1]
      if (k === undefined) return
      active.delete(k)
      const i = order.lastIndexOf(k)
      if (i >= 0) order.splice(i, 1)
    },
    isActive(key = 'default'): boolean {
      return active.has(key)
    },
  }
}

export type InFlightGuard = ReturnType<typeof createInFlightGuard>

/** Per-component in-flight guard for mutations. Usage:
 *  if (!guard.tryStart()) return; setBusy(true);
 *  try { ... } finally { guard.end(); setBusy(false) } */
export function useInFlightGuard(): InFlightGuard {
  const [guard] = React.useState(createInFlightGuard)
  return guard
}

/** Finite number or fallback — NaN/undefined/null/string junk safe. */
export function safeNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

/** Rating label: '4.5' or an honest dash, never NaN/undefined crash. */
export function fmtRating(value: unknown): string {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n > 0 ? n.toFixed(1) : '—'
}

/** Array or empty array — partial API payloads never crash a .map. */
export function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : []
}

/** Translated string, or the English fallback while the key is still
 *  missing from the i18n packs (t() returns the raw key then). */
export function tOr(
  t: (key: string, vars?: Record<string, string | number>) => string,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
): string {
  const v = t(key, vars)
  return v === key ? fallback : v
}

/** Visible-count state for capped lists: resets when the reset key
 *  (search/filter/sort) changes so load-more never hides matches. */
export function useVisibleCount(step: number, resetKey: string) {
  const [count, setCount] = React.useState(step)
  const [seenKey, setSeenKey] = React.useState(resetKey)
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setCount(step)
  }
  return {
    count,
    showMore: () => setCount((c) => c + step),
    showAll: () => setCount(Number.MAX_SAFE_INTEGER),
  }
}

/** Honest cap footer: "Showing X of Y" + load-more, or nothing when
 *  everything is already visible. Never a silent slice. */
export function ShowMore({
  shown,
  total,
  onMore,
  label,
  countLabel,
}: {
  shown: number
  total: number
  onMore: () => void
  label: string
  countLabel: string
}) {
  if (total <= shown) return null
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
      <span className="text-sm text-sw-muted" role="status">{countLabel}</span>
      <button
        type="button"
        onClick={onMore}
        className="p-press inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-semibold text-sw-forest outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
      >
        {label}
      </button>
    </div>
  )
}

/** Pill search field matching the pharmacy toolbar language. */
export function ListSearch({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  label: string
}) {
  return (
    <label className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-full border border-input bg-sw-card px-5 focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40">
      <span className="sr-only">{label}</span>
      <input
        type="search"
        inputMode="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="hit-area shrink-0 rounded-full px-2 text-base font-semibold text-sw-forest outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          ×
        </button>
      ) : null}
    </label>
  )
}

/** Pill sort select matching the pharmacy toolbar language. */
export function SortSelect({
  value,
  onChange,
  label,
  options,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  options: { value: string; label: string }[]
}) {
  return (
    <label className="flex min-h-14 shrink-0 items-center gap-2 rounded-full border border-input bg-sw-card px-4 focus-within:border-sw-olive/60 focus-within:ring-[3px] focus-within:ring-sw-olive/40">
      <span className="text-sm font-semibold text-sw-muted">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="min-h-12 min-w-0 bg-transparent text-base font-semibold text-sw-ink outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  )
}
