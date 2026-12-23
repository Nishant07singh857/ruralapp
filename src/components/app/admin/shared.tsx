'use client'

import * as React from 'react'

/**
 * Admin Panel Premium V2 — shared presentation system (Clevaro tokens
 * only: cream #FAF7F0, mint #E3EFE7, forest #0B3B36, lime #E8C476,
 * olive #8A6414, ink #10201B). Presentation only: no data fetching, no
 * handlers beyond what callers pass in.
 *
 * AA notes: olive text on mint is 4.21:1 and on sage 4.35:1 — both fail
 * AA for body/caption text, so mint/sage surfaces carry forest text
 * (10.59:1 / 10.95:1). Lime is a fill with forest text, never text on
 * cream/mint.
 */

/** Showcase KPI scale (mockup x1.28): label 14 uppercase, value 30 bold, sub 14 bold. */
export const kLabelClass =
  'text-sm font-bold uppercase tracking-[0.06em] text-sw-muted'
export const kValClass =
  'text-3xl font-bold tracking-tight tabular-nums text-sw-forest'
export const kSubClass = 'text-sm font-bold text-sw-muted'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive'

/** Clickable ledger card: press motion + visible keyboard focus. */
export const ledgerCardClass = `pressable cursor-pointer transition-colors duration-200 ease-out hover:border-sw-olive/60 hover:bg-sw-sage/60 ${focusRing}`

/* ---------------- Charts (recharts, Clevaro-styled) ---------------- */

/**
 * Series palette in token order. Sage/hairline slices disappear on a
 * white card, so later series reuse forest/olive at lower opacity —
 * still distinguishable, still tokens only. Pair with the ledger
 * legend below (word + value + share), never colour alone.
 */
// Max 4 series colours (48-term audit): beyond four, colour stops
// carrying meaning — cap slices (capSlices below) and let the ledger
// legend's words/values do the work.
export const CHART_SERIES: { fill: string; fillOpacity: number }[] = [
  { fill: 'var(--sw-forest)', fillOpacity: 1 },
  { fill: 'var(--sw-olive)', fillOpacity: 1 },
  { fill: 'var(--sw-lime)', fillOpacity: 1 },
  { fill: 'var(--sw-muted)', fillOpacity: 1 },
]

/**
 * Cap a pie/donut at top-5 slices + one summed "Other" slice
 * (48-term audit). Sorted descending; the summed slice keeps the
 * caller's extra fields off the first dropped row (e.g. status).
 * Pass the same capped array to chart AND legend so they agree.
 */
export function capSlices<T extends { name: string; value: number }>(
  data: T[],
  otherLabel: string,
  maxSlices = 5,
): T[] {
  const sorted = [...data].sort((a, b) => b.value - a.value)
  if (sorted.length <= maxSlices) return sorted
  const rest = sorted.slice(maxSlices)
  return [
    ...sorted.slice(0, maxSlices),
    { ...rest[0], name: otherLabel, value: rest.reduce((sum, d) => sum + d.value, 0) },
  ]
}

export const chartSeries = (i: number) => CHART_SERIES[i % CHART_SERIES.length]

/** Axis ticks: 14px floor (secondary ≥14), muted ink, no tick lines. */
export const chartTick = { fontSize: 14, fill: 'var(--sw-muted)' } as const

/** Clean grid: horizontal hairlines only, dashed, no chart junk. */
export const chartGridProps = {
  stroke: 'var(--sw-hairline)',
  strokeDasharray: '3 6',
  vertical: false,
} as const

export const chartCursor = { fill: 'var(--sw-sage)', opacity: 0.7 } as const

/** Stripe-style tooltip: forest pill, cream text, lime label. */
export const chartTooltipStyle: React.CSSProperties = {
  background: 'var(--sw-forest)',
  border: 'none',
  borderRadius: 16,
  padding: '10px 14px',
  fontSize: 14,
  color: 'var(--sw-cream)',
  boxShadow: '0 12px 32px -16px rgb(7 39 28 / 0.45)',
}
export const chartTooltipLabelStyle: React.CSSProperties = {
  color: 'var(--sw-lime)',
  fontWeight: 600,
  marginBottom: 2,
}
export const chartTooltipItemStyle: React.CSSProperties = {
  color: 'var(--sw-cream)',
  fontVariantNumeric: 'tabular-nums',
}

/** Compact axis money (paise in): ₹500 / ₹1.2k / ₹3.4L — plot stays wide at 320px. */
export function compactINR(paise: number): string {
  const rupees = paise / 100
  const abs = Math.abs(rupees)
  const sign = rupees < 0 ? '-' : ''
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(1).replace(/\.0$/, '')}L`
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${sign}₹${Math.round(abs)}`
}

/**
 * Ledger legend for donut/pie charts: dot + word + value + share, one
 * row per slice. Replaces the default recharts legend (11px, colour
 * alone) with Zerodha-style readable rows at every width.
 */
export function PieLedgerLegend({
  data,
}: {
  data: { name: string; value: number }[]
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0)
  return (
    <ul className="mt-2 divide-y divide-sw-hairline">
      {data.map((d, i) => (
        <li
          key={`${d.name}-${i}`}
          className="flex min-h-12 items-center gap-3 py-1.5 text-base"
        >
          <span
            aria-hidden
            className="size-3 shrink-0 rounded-full"
            style={{
              background: chartSeries(i).fill,
              opacity: chartSeries(i).fillOpacity,
            }}
          />
          <span className="min-w-0 flex-1 break-words text-sw-ink">{d.name}</span>
          <span className="shrink-0 font-bold tabular-nums text-sw-forest">
            {d.value.toLocaleString('en-IN')}
          </span>
          <span className="w-14 shrink-0 text-end text-sm font-bold tabular-nums text-sw-muted">
            {total > 0 ? `${((d.value / total) * 100).toFixed(1)}%` : '—'}
          </span>
        </li>
      ))}
    </ul>
  )
}

/* ---------------- v6: Stripe/Linear-grade admin system ----------------
 * Dark forest hero band (one per screen, varied content), hairline row
 * lists instead of card grids, age-urgency pills for queues, animated
 * ledger bars, shimmer skeletons shaped like the real content.
 * AA on forest-deep: cream 13.9:1, lime 9.8:1, cream/75 ≈ 8.6:1.
 * Motion: transform/opacity/width only, all motion-reduce safe. */

export function initialsOf(name?: string | null): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return parts.slice(0, 2).map((p) => p[0]).join('').toUpperCase()
}

/** % change of second half vs first half of a real series; null if no base. */
export function seriesDeltaPct(series: number[]): number | null {
  if (series.length < 2) return null
  const half = Math.floor(series.length / 2)
  const prev = series.slice(series.length - half * 2, series.length - half).reduce((a, b) => a + b, 0)
  const last = series.slice(series.length - half).reduce((a, b) => a + b, 0)
  if (prev <= 0) return null
  return Math.round(((last - prev) / prev) * 1000) / 10
}

export interface AgeInfo { hours: number; tone: 'fresh' | 'waiting' | 'urgent' | 'critical' }

/** Queue age urgency: <4h fresh, <24h waiting, <72h urgent, else critical. */
export function ageInfo(iso?: string | null): AgeInfo | null {
  if (!iso) return null
  const ms = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(ms)) return null
  const hours = Math.max(0, ms / 3_600_000)
  const tone = hours < 4 ? 'fresh' : hours < 24 ? 'waiting' : hours < 72 ? 'urgent' : 'critical'
  return { hours, tone }
}

const AGE_TONE_CLASS: Record<AgeInfo['tone'], string> = {
  fresh: 'bg-sw-mint text-sw-forest border-sw-hairline',
  waiting: 'bg-sw-sage text-sw-forest border-sw-hairline',
  urgent: 'bg-sw-lime text-sw-forest-deep border-transparent',
  critical: 'bg-destructive/10 text-destructive border-destructive/40',
}

/** "3h waiting" pill; colour + words, never colour alone. */
export function AgePill({ iso, t }: { iso?: string | null; t: (k: string, v?: Record<string, string | number>) => string }) {
  const age = ageInfo(iso)
  if (!age) return null
  const label = age.hours < 1
    ? t('admin6.age.justNow')
    : age.hours < 24
      ? t('admin6.age.hours', { n: Math.floor(age.hours) })
      : t('admin6.age.days', { n: Math.floor(age.hours / 24) })
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-sm font-bold tabular-nums ${AGE_TONE_CLASS[age.tone]}`}>
      <span aria-hidden className={`size-1.5 rounded-full ${age.tone === 'critical' ? 'bg-destructive' : age.tone === 'urgent' ? 'bg-sw-forest-deep' : 'bg-sw-olive'}`} />
      {label}
    </span>
  )
}

/**
 * Screen hero: forest-deep band, lime glow, eyebrow + editorial title,
 * one big real number, action slot, optional bottom strip (sparkline /
 * hero stats). Content varies per screen — never the same mint slab.
 */
export function AdminHero({
  eyebrow, title, sub, value, valueLabel, action, children,
}: {
  eyebrow: string
  title: React.ReactNode
  sub?: React.ReactNode
  value?: React.ReactNode
  valueLabel?: string
  action?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <section className="relative overflow-hidden rounded-sheet bg-gradient-to-br from-sw-forest-deep via-sw-forest to-sw-forest-deep p-4 text-sw-cream shadow-[0_24px_48px_-24px_rgb(7_39_28/0.55)] sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -end-24 -top-32 size-80 rounded-full bg-sw-lime/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -start-16 size-72 rounded-full bg-sw-olive/30 blur-3xl" />
      <div className="relative flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-x-8">
        <div className="min-w-0 max-w-2xl">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold uppercase tracking-[0.12em] text-sw-lime">
            <span aria-hidden className="text-sm leading-none">✦</span>{eyebrow}
          </p>
          <h1 className="mt-1.5 break-words text-2xl font-medium leading-[1.15] tracking-tight sm:text-[30px]">{title}</h1>
          {sub ? <p className="mt-2 max-w-xl break-words text-base leading-relaxed text-sw-cream/85">{sub}</p> : null}
        </div>
        <div className="flex min-w-0 max-w-full flex-col items-start gap-3 sm:items-end">
          {action}
          {value != null ? (
            <div className="min-w-0 max-w-full sm:text-end">
              <div className="break-words text-[32px] font-bold leading-none tabular-nums tracking-tight sm:text-4xl">{value}</div>
              {valueLabel ? <div className="mt-1 break-words text-sm font-bold uppercase tracking-[0.06em] text-sw-lime">{valueLabel}</div> : null}
            </div>
          ) : null}
        </div>
      </div>
      {children ? <div className="relative mt-4 border-t border-sw-cream/15 pt-4">{children}</div> : null}
    </section>
  )
}

/** Mini stat for the hero bottom strip (dark surface). */
export function HeroStat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="break-words text-sm font-bold uppercase tracking-[0.04em] text-sw-cream/75">{label}</div>
      <div className="mt-0.5 break-words text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">{value}</div>
      {sub ? <div className="break-words text-sm font-medium text-sw-lime">{sub}</div> : null}
    </div>
  )
}

/** White hairline container for RichRow lists (Linear-style table). */
export function RowList({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <div aria-label={label} className="overflow-hidden rounded-card border border-sw-hairline bg-sw-card shadow-[0_1px_2px_rgb(7_39_28/0.05)] [&>*]:rounded-none [&>*]:border-0 [&>*+*]:border-t [&>*+*]:border-sw-hairline">
      {children}
    </div>
  )
}

/** Animated ledger bar row: label + value + share bar (real data only). */
export function BarRow({
  label, value, pct, tone = 'forest', sub,
}: {
  label: React.ReactNode
  value: React.ReactNode
  pct: number
  tone?: 'forest' | 'olive' | 'lime' | 'danger'
  sub?: string
}) {
  const bar = tone === 'olive' ? 'bg-sw-olive' : tone === 'lime' ? 'bg-sw-lime' : tone === 'danger' ? 'bg-destructive' : 'bg-sw-forest'
  return (
    <div className="py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 break-words text-base font-medium text-sw-ink">{label}</span>
        <span className="shrink-0 text-base font-bold tabular-nums text-sw-forest">{value}</span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sw-sage" aria-hidden="true">
        <div
          className={`h-full rounded-full ${bar} transition-[width] duration-300 ease-out motion-reduce:transition-none`}
          style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 3 : 0))}%` }}
        />
      </div>
      {sub ? <div className="mt-1 text-sm font-medium text-sw-muted">{sub}</div> : null}
    </div>
  )
}

/** Shimmer skeleton shaped like a row list; announced once. */
export function SkeletonRows({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="overflow-hidden rounded-card border border-sw-hairline bg-sw-card">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} aria-hidden className="flex items-center gap-4 border-sw-hairline px-4 py-4 [&:not(:first-child)]:border-t sm:px-5">
          <div className="size-11 shrink-0 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-4 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none" style={{ width: `${62 - i * 7}%` }} />
            <div className="h-3.5 w-2/5 animate-pulse rounded-full bg-sw-mint motion-reduce:animate-none" />
          </div>
          <div className="h-7 w-16 shrink-0 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none" />
        </div>
      ))}
    </div>
  )
}

/** KPI grid shell: 2-up phone, 4-up laptop; StatHero children vary. */
export function KpiGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
}
