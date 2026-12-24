'use client'

// Shared Clevaro presentation primitives for the delivery surfaces only.
// Status is always word + colour, never colour alone.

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

export const cardClass =
  'rounded-card border border-sw-hairline bg-sw-card p-5 sm:p-6'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

/** Press feedback for raw buttons/links (Button primitive has its own). */
export const pressClass =
  'motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98]'

/** Secondary pill action (48px), thumb-safe. */
export const refreshPillClass = `group inline-flex min-h-12 w-12 shrink-0 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card text-base font-bold text-sw-forest hover:bg-sw-sage sm:w-auto sm:px-4 ${pressClass} ${focusRing}`
export const pillOutlineClass = `inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-bold text-sw-forest hover:bg-sw-sage ${pressClass} ${focusRing}`

const STATUS_TONE: Record<string, string> = {
  ASSIGNED: 'bg-sw-sage text-sw-forest',
  ACCEPTED: 'bg-sw-sage text-sw-forest',
  AT_PHARMACY: 'bg-sw-mint text-sw-forest',
  PICKED_UP: 'bg-sw-mint text-sw-forest',
  IN_TRANSIT: 'bg-sw-mint text-sw-forest',
  ARRIVED: 'bg-sw-lime text-sw-forest',
  DELIVERED: 'bg-sw-forest text-sw-cream',
}

export function StatusPill({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={`inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold [overflow-wrap:anywhere] ${
        STATUS_TONE[status] || 'bg-sw-sage text-sw-forest'
      }`}
    >
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-current opacity-70" />
      {label}
    </span>
  )
}

/** One ledger line: label left, value right, hairline between rows. */
export function LedgerRow({
  label,
  children,
  strong = false,
}: {
  label: React.ReactNode
  children: React.ReactNode
  strong?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-sw-hairline py-3 last:border-b-0 last:pb-0 first:pt-0">
      <span className="min-w-0 break-words text-base text-sw-muted">{label}</span>
      <span
        className={`max-w-[55%] shrink-0 break-words text-end tabular-nums text-sw-ink ${
          strong ? 'text-xl font-bold text-sw-forest' : 'text-base font-bold'
        }`}
      >
        {children}
      </span>
    </div>
  )
}

/**
 * Segmented 4-digit OTP entry — showcase otp-boxes: white 56x64 boxes,
 * 16px radius, filled = sage + olive border, cursor = forest ring.
 * One string state stays with the caller; paste fills all boxes.
 */
export function OtpBoxes({
  value,
  onChange,
  label,
  describedBy,
}: {
  value: string
  onChange: (next: string) => void
  label: string
  describedBy?: string
}) {
  const refs = React.useRef<(HTMLInputElement | null)[]>([])
  const digits = value.padEnd(4, ' ').slice(0, 4).split('')

  const setDigit = (i: number, raw: string) => {
    const cleaned = raw.replace(/[^0-9]/g, '')
    if (!cleaned) {
      onChange((value.slice(0, i) + value.slice(i + 1)).slice(0, 4))
      return
    }
    const next = (value.slice(0, i) + cleaned + value.slice(i + cleaned.length)).slice(0, 4)
    onChange(next)
    refs.current[Math.min(i + cleaned.length, 3)]?.focus()
  }

  return (
    <div className="flex gap-2" role="group" aria-label={label}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el }}
          value={d.trim()}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i].trim() && i > 0) {
              e.preventDefault()
              onChange((value.slice(0, i - 1) + value.slice(i)).slice(0, 4))
              refs.current[i - 1]?.focus()
            }
          }}
          onPaste={(e) => {
            e.preventDefault()
            setDigit(0, e.clipboardData.getData('text'))
          }}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={i === 0 ? 4 : 1}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          enterKeyHint="done"
          aria-label={`${label} ${i + 1}/4`}
          aria-describedby={describedBy}
          className={`h-16 w-14 shrink-0 rounded-card ${i === 2 ? 'ms-3' : ''} border-[1.5px] text-center text-2xl font-bold tabular-nums text-sw-forest caret-sw-forest outline-none transition-[border-color,background-color,box-shadow] duration-200 ease-out focus:border-sw-forest focus:shadow-[0_0_0_3px_var(--sw-mint)] ${
            d.trim()
              ? 'border-sw-olive bg-sw-sage'
              : 'border-sw-hairline bg-sw-card'
          }`}
        />
      ))}
    </div>
  )
}

/* ---- Swasth v6: shared design components behind typed adapters ----
   Built in parallel to an exact prop API; re-exported here so delivery
   screens speak one vocabulary (see pharmacy/ui.tsx for the rationale). */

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
      tone={tone === 'forest' ? 'forest' : tone === 'mint' || tone === 'olive' ? 'mint' : 'cream'}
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

export function EmptyArt({ kind, title, sub, action, className }: {
  kind: string
  title: React.ReactNode
  sub?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return <EmptyArtBase kind={EMPTY_KIND[kind] ?? 'box'} title={title} sub={sub} action={action} className={className} />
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

/** Staggered entrance — delay capped so lists never crawl. */
export function rise(i = 0): { className: string; style: React.CSSProperties } {
  return {
    className: 'motion-safe:animate-slide-up-fade',
    style: { animationDelay: `${Math.min(i, 5) * 40}ms`, animationFillMode: 'backwards' },
  }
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
  if (m < 1) return t('delv6.age.justNow')
  if (m < 60) return t('delv6.age.minutes', { n: m })
  if (m < 60 * 24) return t('delv6.age.hours', { n: Math.floor(m / 60) })
  return t('delv6.age.days', { n: Math.floor(m / (60 * 24)) })
}

/**
 * Waiting-age pill for an open delivery. Colour is earned by real age
 * only: <20m calm · 20–45m lime · >45m danger. Word + colour, AA.
 */
export function AgePill({
  t,
  iso,
  dark = false,
}: {
  t: T
  iso: string | null | undefined
  dark?: boolean
}) {
  const label = ageLabel(t, iso)
  if (!label) return null
  const m = ageMinutes(iso)
  const level = m > 45 ? 'danger' : m >= 20 ? 'amber' : 'calm'
  const cls = dark
    ? level === 'danger'
      ? 'bg-destructive text-destructive-foreground'
      : level === 'amber'
        ? 'bg-sw-lime text-sw-forest'
        : 'bg-sw-cream/10 text-sw-cream'
    : level === 'danger'
      ? 'bg-destructive/10 text-destructive'
      : level === 'amber'
        ? 'bg-sw-lime text-sw-forest'
        : 'bg-sw-mint text-sw-forest'
  return (
    <span
      className={`inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-sm font-extrabold tabular-nums [overflow-wrap:anywhere] ${cls}`}
    >
      <span
        aria-hidden
        className={`size-2 rounded-full bg-current ${level === 'danger' ? 'motion-safe:animate-pulse' : ''}`}
      />
      {level === 'danger' ? `${t('delv6.urgency.urgent')} · ` : ''}
      {label}
    </span>
  )
}

/** Shimmer skeleton shaped like a rider queue (hero + stop rows). */
export function SkeletonRows({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="rounded-sheet bg-sw-mint p-5 sm:p-8">
        <div className="h-4 w-32 rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-3 h-11 w-2/3 max-w-sm rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-5 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 rounded-card bg-sw-card motion-safe:animate-pulse" />
          ))}
        </div>
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden
          className="rounded-card border border-sw-hairline bg-sw-card p-5"
          style={{ opacity: 1 - i * 0.16 }}
        >
          <div className="h-7 w-1/2 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="mt-3 h-4 w-2/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="mt-5 h-14 w-full rounded-full bg-sw-sage motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  )
}
