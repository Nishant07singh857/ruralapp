'use client'

// Swasth v6 pharmacy presentation layer. The shared design components
// (sparkline/stat-hero/…) are built in parallel to an exact prop API;
// they are wrapped here behind typed adapters so every pharmacy
// screen speaks one vocabulary and a tone/kind enum tweak in the design
// layer is a one-line fix here, not a 13-screen sweep. Everything else
// in this file is pharmacy-only presentation: age/urgency from REAL
// timestamps, stock bars from REAL quantities, shimmer skeletons.

import * as React from 'react'
import { Sparkline as SparklineBase } from '@/components/design/sparkline'
import { StatHero as StatHeroBase } from '@/components/design/stat-hero'
import { ProgressRing as ProgressRingBase } from '@/components/design/progress-ring'
import { Segmented as SegmentedBase } from '@/components/design/segmented'
import { RichRow as RichRowBase } from '@/components/design/rich-row'
import { ActivityFeed as ActivityFeedBase } from '@/components/design/activity-feed'
import { Timeline as TimelineBase } from '@/components/design/timeline'
import { EmptyArt as EmptyArtBase } from '@/components/design/empty-art'
import { SectionCard as SectionCardBase } from '@/components/design/section-card'
import { Eyebrow } from '@/components/design/eyebrow'
import { useAppStore } from '@/store/app-store'

export type Tone = 'forest' | 'lime' | 'mint' | 'olive' | 'amber' | 'danger' | 'muted' | 'cream'

const statusTone = (tone?: Tone) =>
  tone === 'danger' ? 'bad' as const
  : tone === 'amber' || tone === 'lime' ? 'warn' as const
  : tone === 'mint' ? 'info' as const
  : tone === 'muted' ? 'muted' as const
  : 'ok' as const

export function Sparkline({ data, height, tone }: { data: number[]; height?: number; tone?: Tone }) {
  return <SparklineBase data={data} height={height} tone={tone === 'lime' ? 'lime' : tone === 'olive' ? 'olive' : 'forest'} />
}

export function StatHero({ label, value, sub, delta, deltaLabel, spark, tone, icon, action }: {
  label: React.ReactNode
  value: React.ReactNode
  sub?: React.ReactNode
  /** Number = signed trend; string = pill text (sign read from the text). */
  delta?: number | string
  deltaLabel?: React.ReactNode
  spark?: number[]
  tone?: Tone
  icon?: React.ReactNode
  action?: React.ReactNode
}) {
  const numeric = typeof delta === 'number' ? delta
    : typeof delta === 'string' ? (Number.parseFloat(delta) || (delta.trim().startsWith('-') ? -1 : 1))
    : undefined
  const pill = typeof delta === 'string'
    ? (deltaLabel ? <>{delta} {deltaLabel}</> : delta)
    : deltaLabel
  return (
    <StatHeroBase
      label={label}
      value={value}
      sub={sub}
      delta={numeric}
      deltaLabel={pill}
      spark={spark}
      tone={tone === 'forest' || tone === 'danger' ? 'forest' : tone === 'mint' || tone === 'olive' ? 'mint' : 'cream'}
      icon={icon}
      action={action}
    />
  )
}

export function ProgressRing({ value, size, label, sub, tone }: {
  value: number
  size?: number
  label?: React.ReactNode
  sub?: React.ReactNode
  tone?: Tone
}) {
  return (
    <ProgressRingBase
      value={value}
      size={size}
      label={label}
      sub={sub}
      tone={tone === 'lime' ? 'lime' : tone === 'olive' ? 'olive' : 'forest'}
    />
  )
}

export function Segmented(props: {
  options: { value: string; label: React.ReactNode; badge?: React.ReactNode }[]
  value: string
  onChange: (value: string) => void
  className?: string
  ariaLabel?: string
}) {
  return <SegmentedBase {...props} />
}

export function RichRow({ statusTone: tone, ...props }: {
  avatarText?: string
  icon?: React.ReactNode
  title: React.ReactNode
  sub?: React.ReactNode
  meta?: React.ReactNode
  status?: React.ReactNode
  statusTone?: Tone
  onClick?: () => void
  chevron?: boolean
  right?: React.ReactNode
}) {
  return <RichRowBase {...props} statusTone={statusTone(tone)} />
}

export function ActivityFeed({ items }: {
  items: { icon?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; time?: React.ReactNode; tone?: Tone }[]
}) {
  return (
    <ActivityFeedBase
      items={items.map((item) => ({
        ...item,
        tone: item.tone === 'forest' ? 'forest' as const : statusTone(item.tone),
      }))}
    />
  )
}

export function Timeline({ steps }: {
  steps: { label: React.ReactNode; sub?: React.ReactNode; state: 'done' | 'current' | 'upcoming' | 'todo' }[]
}) {
  return (
    <TimelineBase
      steps={steps.map((step) => ({
        ...step,
        state: step.state === 'upcoming' ? 'todo' as const : step.state,
      }))}
    />
  )
}

const EMPTY_KIND: Record<string, 'box' | 'calendar' | 'pill' | 'chart' | 'shield' | 'search' | 'heart' | 'doc'> = {
  orders: 'box', stock: 'box', import: 'doc', delivery: 'box',
  requests: 'search', customers: 'heart', earnings: 'chart',
  forecast: 'chart', calendar: 'calendar', coldchain: 'shield',
  pharmacy: 'pill', pill: 'pill', search: 'search', doc: 'doc',
  chart: 'chart', shield: 'shield', heart: 'heart', box: 'box',
}

export function EmptyArt({ kind, title, sub, action }: {
  kind: string
  title: React.ReactNode
  sub?: React.ReactNode
  action?: React.ReactNode
}) {
  return <EmptyArtBase kind={EMPTY_KIND[kind] ?? 'box'} title={title} sub={sub} action={action} />
}

export function SectionCard({ title, eyebrow, action, children, tone }: {
  title?: React.ReactNode
  eyebrow?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  tone?: Tone
}) {
  return (
    <SectionCardBase
      title={title}
      eyebrow={eyebrow}
      action={action}
      tone={tone === 'forest' ? 'forest' : tone === 'mint' || tone === 'olive' ? 'mint' : tone === 'cream' ? 'cream' : 'white'}
    >
      {children}
    </SectionCardBase>
  )
}

type T = (key: string, vars?: Record<string, string | number>) => string

/** Staggered entrance — one class, delay capped so lists never crawl. */
export function rise(i = 0): { className: string; style: React.CSSProperties } {
  return {
    className: 'motion-safe:animate-slide-up-fade',
    style: { animationDelay: `${Math.min(i, 5) * 40}ms`, animationFillMode: 'backwards' },
  }
}

/** Editorial pane head: eyebrow, big title + olive accent, sub, actions. */
export function PanelHead({
  eyebrow,
  title,
  accent,
  sub,
  actions,
}: {
  eyebrow: React.ReactNode
  title: React.ReactNode
  accent?: React.ReactNode
  sub?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <Eyebrow className="text-sm font-extrabold">{eyebrow}</Eyebrow>
        <h1 className="mt-1.5 break-words text-[28px] font-bold leading-[1.15] tracking-[-0.02em] text-sw-forest sm:text-[32px]">
          {title}
          {accent ? (
            <>
              {' '}
              <span className="text-sw-olive">{accent}</span>
            </>
          ) : null}
        </h1>
        {sub ? <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

/** Minutes since a real timestamp; NaN-safe. */
export function ageMinutes(iso: string | null | undefined): number {
  if (!iso) return NaN
  const then = new Date(iso).getTime()
  if (!Number.isFinite(then)) return NaN
  return Math.max(0, Math.floor((Date.now() - then) / 60000))
}

export function ageLabel(t: T, iso: string | null | undefined): string {
  const m = ageMinutes(iso)
  if (!Number.isFinite(m)) return ''
  if (m < 1) return t('pharmv6.age.justNow')
  if (m < 60) return t('pharmv6.age.minutes', { n: m })
  if (m < 60 * 24) return t('pharmv6.age.hours', { n: Math.floor(m / 60) })
  return t('pharmv6.age.days', { n: Math.floor(m / (60 * 24)) })
}

/**
 * Urgency from age only, and only while work is still open (caller
 * passes open=false for settled rows so history never screams).
 * <15m fresh · 15–45m waiting · >45m urgent. Word + colour, AA pairs.
 */
export function urgencyTone(iso: string | null | undefined, open: boolean): Tone {
  if (!open) return 'muted'
  const m = ageMinutes(iso)
  if (!Number.isFinite(m)) return 'muted'
  if (m > 45) return 'danger'
  if (m >= 15) return 'amber'
  return 'olive'
}

export function AgePill({
  t,
  iso,
  open = true,
  dark = false,
}: {
  t: T
  iso: string | null | undefined
  open?: boolean
  dark?: boolean
}) {
  const label = ageLabel(t, iso)
  if (!label) return null
  const tone = urgencyTone(iso, open)
  const cls = dark
    ? tone === 'danger'
      ? 'bg-destructive text-destructive-foreground'
      : tone === 'amber'
        ? 'bg-sw-lime text-sw-forest'
        : 'bg-sw-cream/10 text-sw-cream'
    : tone === 'danger'
      ? 'bg-destructive/10 text-destructive'
      : tone === 'amber'
        ? 'bg-sw-lime text-sw-forest'
        : tone === 'olive'
          ? 'bg-sw-mint text-sw-forest'
          : 'bg-sw-sage text-sw-muted'
  const word =
    open && tone === 'danger'
      ? t('pharmv6.urgency.urgent')
      : open && tone === 'amber'
        ? t('pharmv6.urgency.waiting')
        : null
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-sm font-extrabold tabular-nums ${cls}`}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full bg-current ${tone === 'danger' && open ? 'motion-safe:animate-pulse' : ''}`}
      />
      {word ? `${word} · ` : ''}
      {label}
    </span>
  )
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .map((p) => p[0] || '')
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?'
  )
}

/** Shimmer skeleton shaped like the screen it replaces (hero + rows). */
export function SkeletonRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="rounded-card bg-sw-mint p-5">
        <div className="h-4 w-28 rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-3 h-11 w-2/3 max-w-sm rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-3 h-4 w-1/2 max-w-xs rounded-full bg-sw-sage motion-safe:animate-pulse" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden
          className="flex items-center gap-4 rounded-card border border-sw-hairline bg-sw-card p-4 sm:p-5"
          
        >
          <div className="size-12 shrink-0 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-5 w-2/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="h-4 w-1/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          </div>
          <div className="h-9 w-20 shrink-0 rounded-full bg-sw-sage motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  )
}

/**
 * Stock level bar. Scale is honest and labelled by the caller: full =
 * 4× the low-stock threshold, so a low bar really means low.
 */
export function StockBar({
  quantity,
  threshold = 5,
  label,
}: {
  quantity: number
  threshold?: number
  label: string
}) {
  const pct = Math.max(quantity > 0 ? 4 : 0, Math.min(100, (quantity / (threshold * 4)) * 100))
  const cls = quantity === 0 ? 'bg-destructive' : quantity <= threshold ? 'bg-warning' : 'bg-sw-olive'
  return (
    <div role="img" aria-label={label} className="h-2 overflow-hidden rounded-full bg-sw-mint">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none ${cls}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

/** Labelled mini bar chart from real values; max bar is lime, rest olive/mint. */
export function MiniBars({
  data,
  labels,
  ariaLabel,
  format,
}: {
  data: number[]
  labels?: string[]
  ariaLabel: string
  format?: (v: number) => string
}) {
  // Data-viz saaf: kabhi 7 se zyada bars nahi (Miller/Hick) — sabse
  // recent 7, har bar par seedha value + label, legend ki zaroorat nahi.
  const rows = data.slice(-7)
  const rowLabels = labels?.slice(-7)
  const max = Math.max(...rows, 1)
  return (
    <div className="flex h-28 items-end gap-2" role="img" aria-label={ariaLabel}>
      {rows.map((v, i) => (
        <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5 self-stretch">
          <span className="max-w-full truncate text-sm font-bold tabular-nums text-sw-forest">
            {format ? format(v) : v}
          </span>
          <div
            className={`w-full rounded-t-lg rounded-b transition-[height] duration-300 ease-out motion-reduce:transition-none ${
              v === max && v > 0 ? 'bg-sw-lime ring-1 ring-inset ring-sw-olive/50' : 'bg-sw-olive'
            }`}
            style={{ height: `${Math.max(v > 0 ? 8 : 3, (v / max) * 68)}%` }}
          />
          {rowLabels?.[i] ? (
            <span className="max-w-full truncate text-sm font-semibold text-sw-muted">{rowLabels[i]}</span>
          ) : null}
        </div>
      ))}
    </div>
  )
}

/** Last-N-days buckets from real timestamps (oldest → today). */
export function dailyBuckets<T extends { createdAt: string }>(
  rows: T[],
  days: number,
  value: (row: T) => number
): number[] {
  const out = new Array<number>(days).fill(0)
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  for (const r of rows) {
    const d = new Date(r.createdAt)
    if (!Number.isFinite(d.getTime())) continue
    d.setHours(0, 0, 0, 0)
    const idx = days - 1 - Math.round((start.getTime() - d.getTime()) / 86400000)
    if (idx >= 0 && idx < days) out[idx] += value(r)
  }
  return out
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

/** India-format date ("19 Dec 2026") — never the US 12/19/2026 form. */
export function fmtDate(iso: string | Date): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
    : '—'
}

/** India-format date + time, no seconds ("19 Dec 2026, 4:10 pm"). */
export function fmtDateTime(iso: string | Date): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '—'
}

/** Plain duration ("45 min", "3 hr") for countdowns — no "ago". */
export function durationLabel(t: T, minutes: number): string {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return t('pharmv6.duration.minutes', { n: m })
  if (m < 60 * 24) return t('pharmv6.duration.hours', { n: Math.floor(m / 60) })
  return t('pharmv6.duration.days', { n: Math.floor(m / (60 * 24)) })
}
