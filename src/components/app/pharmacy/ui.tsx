'use client'

// Swasth pharmacy presentation layer — Dribbble-style SaaS board
// language (Ronas IT shot) in the house emerald/ivory/gold/mint
// palette: pale canvas, white cards radius 16–20px, pill controls,
// pastel tag pills, status dot + label + count columns, grey progress
// track with dark fill, overlapping avatars, soft/no shadows,
// hierarchy by weight, gradient only for the waiting-queue hero.
// Same prop APIs as before, so every pharmacy screen picks the new
// language up without a sweep. Age/urgency/stock bars are computed
// from REAL timestamps/quantities only. Panel density deviation
// (owner 'same size' demand): board tags 11px, desc 12px, nav 13px,
// 36px pills inside pharmacy only; body elsewhere unchanged.

import * as React from 'react'
import { ChevronRight } from 'lucide-react'
import { Sparkline as SparklineBase } from '@/components/design/sparkline'
import { ProgressRing as ProgressRingBase } from '@/components/design/progress-ring'
import { ActivityFeed as ActivityFeedBase } from '@/components/design/activity-feed'
import { Timeline as TimelineBase } from '@/components/design/timeline'
import { EmptyArt as EmptyArtBase } from '@/components/design/empty-art'
import { SkeletonRows as SharedSkeletonRows } from '@/components/design/panel-primitives'
import { useAppStore } from '@/store/app-store'
import { cn } from '@/lib/utils'

export type Tone = 'forest' | 'lime' | 'mint' | 'olive' | 'amber' | 'danger' | 'muted' | 'cream'

const statusTone = (tone?: Tone) =>
  tone === 'danger' ? 'bad' as const
  : tone === 'amber' || tone === 'lime' ? 'warn' as const
  : tone === 'mint' ? 'info' as const
  : tone === 'muted' ? 'muted' as const
  : 'ok' as const

/** Pastel tag pill (shot language): soft wash, dark AA text, dot. */
export function TagPill({ tone = 'sage', dot = true, small = false, children, className }: {
  tone?: 'mint' | 'gold' | 'rose' | 'sky' | 'sage'
  dot?: boolean
  /** Reference 11px tag (pharmacy panel density deviation). */
  small?: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <span className={cn('ph-tag', small && 'ph-tag-sm', `ph-tag-${tone}`, className)}>
      {dot ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" /> : null}
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </span>
  )
}

export function toneToTag(tone?: Tone): 'mint' | 'gold' | 'rose' | 'sky' | 'sage' {
  return tone === 'danger' ? 'rose'
    : tone === 'amber' || tone === 'lime' ? 'gold'
    : tone === 'mint' ? 'sky'
    : tone === 'muted' ? 'sage'
    : 'mint'
}

/** Grey track, dark fill — value is a real 0–100 share, labelled. */
export function ProgressTrack({ value, label, tone }: {
  value: number
  label: string
  tone?: 'warn' | 'bad'
}) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div role="img" aria-label={label} className="ph-track">
      <div
        className={cn('ph-fill', tone === 'warn' && 'ph-fill-warn', tone === 'bad' && 'ph-fill-bad')}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

const AVATAR_WASHES = [
  'bg-sw-mint text-sw-forest',
  'bg-[#f6ead0] text-[#6e4f0e]',
  'bg-[#deebf4] text-[#1d5c8a]',
  'bg-[#f9e1da] text-[#7a1f16]',
] as const

/** Overlapping initials avatars from real names (shot language). */
export function AvatarStack({ names, max = 4, onDark = false, label, size = 36 }: {
  names: string[]
  max?: number
  onDark?: boolean
  label?: string
  /** Reference board footer stack is 22px. */
  size?: number
}) {
  if (names.length === 0) return null
  const shown = names.slice(0, max)
  const extra = names.length - shown.length
  return (
    <span className="inline-flex items-center" role="img" aria-label={label ?? names.join(', ')}>
      {shown.map((name, i) => (
        <span
          key={`${name}-${i}`}
          aria-hidden
          className={cn(
            'ph-avatar text-[11px]',
            onDark && 'ph-avatar-on-dark',
            AVATAR_WASHES[i % AVATAR_WASHES.length],
            i > 0 && '-ms-1.5',
          )}
          style={{ width: size, height: size }}
        >
          {initials(name)}
        </span>
      ))}
      {extra > 0 ? (
        <span
          aria-hidden
          className={cn(
            'ph-avatar -ms-1.5 bg-sw-forest text-[11px] text-sw-lime',
            onDark && 'ph-avatar-on-dark bg-sw-lime text-sw-forest',
          )}
          style={{ width: size, height: size }}
        >
          +{extra}
        </span>
      ) : null}
    </span>
  )
}

/** Kanban column: dot + 13px semibold label + count right, no
 *  column background — white cards float on the canvas (reference). */
export function BoardColumn({ label, count, dotClass, children, footer }: {
  label: React.ReactNode
  count: React.ReactNode
  dotClass: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <section aria-label={typeof label === 'string' ? label : undefined} className="ph-col min-w-0">
      <header className="mb-2.5 flex items-center gap-1.5 px-0.5">
        <span aria-hidden className={cn('size-2 shrink-0 rounded-full', dotClass)} />
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-sw-ink dark:text-sw-cream">
          {label}
        </h3>
        <span className="shrink-0 text-[12px] font-medium tabular-nums text-sw-muted">
          {count}
        </span>
      </header>
      <div className="space-y-3">{children}</div>
      {footer ? <div className="mt-2.5 px-0.5">{footer}</div> : null}
    </section>
  )
}

export function Sparkline({ data, height, tone }: { data: number[]; height?: number; tone?: Tone }) {
  return <SparklineBase data={data} height={height} tone={tone === 'lime' ? 'lime' : tone === 'olive' ? 'olive' : 'forest'} />
}

/**
 * KPI card in board language: white radius-20 card, pastel icon chip,
 * label 14/600 muted, numeral by weight, pastel delta pill. Tone
 * 'forest' is the one gradient moment (waiting queue); every other
 * tone stays white so the board reads calm.
 */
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
  const dark = tone === 'forest' || tone === 'danger'
  const numeric = typeof delta === 'number' ? delta
    : typeof delta === 'string' ? (Number.parseFloat(delta) || (delta.trim().startsWith('-') ? -1 : 1))
    : undefined
  const pill = typeof delta === 'string'
    ? (deltaLabel ? <>{delta} {deltaLabel}</> : delta)
    : deltaLabel
  const showDelta = numeric != null && Number.isFinite(numeric)
  return (
    <section className={cn('min-w-0 p-5', dark ? 'ph-hero' : 'ph-card')}>
      <div className="flex flex-wrap items-start gap-3">
        {icon ? (
          <span
            aria-hidden
            className={cn(
              'flex size-11 shrink-0 items-center justify-center rounded-full [&>svg]:size-5',
              dark ? 'bg-white/12 text-sw-lime' : 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime',
            )}
          >
            {icon}
          </span>
        ) : null}
        <p className={cn(
          'min-w-[6.5rem] flex-1 break-words pt-2 text-xs font-semibold leading-snug',
          dark ? 'text-sw-cream/80' : 'text-sw-muted',
        )}>
          {label}
        </p>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <p className={cn(
        'mt-3 text-[clamp(1.875rem,6vw,2.375rem)] font-semibold leading-[1.05] tracking-[-0.02em] tabular-nums [overflow-wrap:anywhere]',
        dark ? 'text-sw-cream' : 'text-sw-forest dark:text-sw-cream',
      )}>
        {value}
      </p>
      {showDelta || sub ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          {showDelta ? (
            <span className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums leading-tight',
              numeric > 0
                ? dark ? 'bg-sw-lime text-sw-forest' : 'ph-tag ph-tag-mint'
                : numeric < 0
                  ? 'ph-tag ph-tag-rose'
                  : dark ? 'bg-white/15 text-sw-cream' : 'ph-tag ph-tag-sage',
            )}>
              <span aria-hidden>{numeric > 0 ? '▲' : numeric < 0 ? '▼' : '●'}</span>
              {pill ?? numeric}
            </span>
          ) : null}
          {sub ? (
            <span className={cn(
              'min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]',
              dark ? 'text-sw-cream/85' : 'text-sw-muted',
            )}>
              {sub}
            </span>
          ) : null}
        </div>
      ) : null}
      {spark && spark.length > 0 ? (
        <div className="mt-4"><Sparkline data={spark} tone={dark ? 'lime' : 'forest'} height={40} /></div>
      ) : null}
    </section>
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

/**
 * Pill filter (shot toolbar): white pill track, emerald selected pill
 * (gold in night mode), pastel count badge. Radiogroup semantics with
 * arrow-key travel; 48px targets; label never under 14px.
 */
export function Segmented({ options, value, onChange, className, ariaLabel }: {
  options: { value: string; label: React.ReactNode; badge?: React.ReactNode }[]
  value: string
  onChange: (value: string) => void
  className?: string
  ariaLabel?: string
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const rtl = typeof document !== 'undefined' && document.dir === 'rtl'
    let next = index
    if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = options.length - 1
    else {
      const dir = e.key === 'ArrowRight' ? 1 : -1
      next = (index + (rtl ? -dir : dir) + options.length) % options.length
    }
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  if (options.length === 0) return null

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        'grid min-w-0 rounded-full border border-sw-hairline bg-white p-1 dark:border-[#1d453c] dark:bg-[#0e2f28]',
        className,
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option, i) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex min-h-12 min-w-0 items-center justify-center gap-1 rounded-full px-1.5 py-2 text-center text-xs leading-tight min-[600px]:text-sm outline-none transition-colors duration-150 focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 min-[600px]:px-4',
              selected
                ? 'bg-sw-forest font-semibold text-white dark:bg-sw-lime dark:text-sw-forest'
                : 'font-medium text-sw-muted hover:bg-sw-sage hover:text-sw-forest dark:hover:bg-white/10 dark:hover:text-sw-cream',
            )}
          >
            <span className="min-w-0 break-words text-center leading-tight">{option.label}</span>
            {option.badge != null ? (
              <span className={cn(
                'inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums leading-none',
                selected
                  ? 'bg-sw-lime text-sw-forest dark:bg-sw-forest dark:text-sw-lime'
                  : 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-cream',
              )}>
                {option.badge}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Board card row: white radius-20, pastel avatar/icon chip, title by
 * weight, pastel status tag with dot, chevron. Whole row is the tap
 * target (≥64px) when onClick is set; text wraps, never clips.
 */
export function RichRow({ avatarText, icon, title, sub, meta, status, statusTone: tone, onClick, chevron, right, compact = false, flat = false }: {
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
  /** Reference board density: 14px title, 12px sub, tighter padding. */
  compact?: boolean
  /** Inside an outer Card: drop the row's own box (bg/border/radius),
      keep the same 14px padding so density does not change. */
  flat?: boolean
}) {
  const showChevron = chevron ?? Boolean(onClick)
  const inner = (
    <>
      {avatarText ? (
        <span aria-hidden className={cn('ph-avatar shrink-0 bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime', compact ? 'size-9 text-[11px]' : 'size-12 text-sm')}>
          {avatarText}
        </span>
      ) : icon ? (
        <span aria-hidden className={cn('flex shrink-0 items-center justify-center bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime', compact ? 'size-9 rounded-[10px] [&>svg]:size-4' : 'size-12 rounded-2xl [&>svg]:size-5')}>
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className={cn('block font-semibold leading-snug text-sw-ink [overflow-wrap:anywhere] dark:text-sw-cream', compact ? 'text-[14px]' : 'text-base')}>
          {title}
        </span>
        {sub ? (
          <span className={cn('mt-0.5 block text-sw-muted [overflow-wrap:anywhere]', compact ? 'text-[12px] leading-normal' : 'text-sm leading-relaxed')}>{sub}</span>
        ) : null}
      </span>
      {right ?? (
        <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-1.5 text-end">
          {status ? <TagPill tone={toneToTag(tone)} small={compact}>{status}</TagPill> : null}
          {meta ? (
            <span className="text-xs leading-snug text-sw-muted tabular-nums [overflow-wrap:anywhere]">{meta}</span>
          ) : null}
        </span>
      )}
      {showChevron ? (
        <ChevronRight aria-hidden className={cn('shrink-0 text-sw-muted rtl:-scale-x-100', compact ? 'size-4' : 'size-5')} />
      ) : null}
    </>
  )
  const classes = cn(
    flat
      ? 'flex min-h-16 w-full min-w-0 items-center gap-3.5 p-3.5 text-start'
      : compact
        ? 'ph-card flex w-full min-w-0 items-center gap-2.5 p-3 text-start'
        : 'ph-card flex min-h-16 w-full min-w-0 items-center gap-3.5 p-4 text-start',
    onClick && 'cursor-pointer outline-none transition-colors duration-150 hover:border-[#c9d8c6] hover:bg-[#fbfdf9] focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99] dark:hover:bg-[#123a31]',
  )
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {inner}
      </button>
    )
  }
  return <div className={classes}>{inner}</div>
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

/** White board card section: title by weight, action pill on the end. */
export function SectionCard({ title, eyebrow, action, children, tone, compact = false }: {
  title?: React.ReactNode
  eyebrow?: React.ReactNode
  action?: React.ReactNode
  children: React.ReactNode
  tone?: Tone
  /** Reference board density: 14px padding, 15px title. */
  compact?: boolean
}) {
  const dark = tone === 'forest' || tone === 'danger'
  const hasHeader = Boolean(title || eyebrow || action)
  return (
    <section
      className={cn(
        compact ? 'min-w-0 p-3.5' : 'min-w-0 p-5 sm:p-6',
        dark
          ? 'ph-hero'
          : tone === 'mint' || tone === 'olive'
            ? 'rounded-[1.25rem] border border-transparent bg-sw-mint text-sw-ink dark:bg-[#175040] dark:text-sw-cream'
            : tone === 'cream' || tone === 'lime'
              ? 'rounded-[1.25rem] border border-sw-hairline bg-sw-cream text-sw-ink dark:border-[#1d453c] dark:bg-[#0a2620] dark:text-sw-cream'
              : 'ph-card',
      )}
    >
      {hasHeader ? (
        <header className={cn('flex flex-wrap items-start gap-x-3 gap-y-2', compact ? 'mb-2.5' : 'mb-4')}>
          <div className="min-w-0 flex-1">
            {eyebrow ? (
              <p className={cn(
                'text-xs font-semibold leading-snug',
                dark ? 'text-sw-lime' : 'text-sw-olive dark:text-sw-lime',
              )}>
                {eyebrow}
              </p>
            ) : null}
            {title ? (
              <h2 className={cn(
                compact ? 'text-[15px] font-semibold leading-snug' : 'text-xl font-semibold leading-snug tracking-[-0.01em]',
                '[overflow-wrap:anywhere]',
                eyebrow && 'mt-1',
                dark ? 'text-sw-cream' : 'text-sw-forest dark:text-sw-cream',
              )}>
                {title}
              </h2>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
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

/**
 * Page head in board language: pastel eyebrow pill, title by weight
 * with a gold-dark accent phrase, sub copy, pill actions on the end.
 */
export function PanelHead({ eyebrow, title, accent, sub, actions }: {
  eyebrow: React.ReactNode
  title: React.ReactNode
  accent?: React.ReactNode
  sub?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1">
        {eyebrow ? <TagPill tone="mint">{eyebrow}</TagPill> : null}
        <h1 className="mt-2.5 break-words text-[1.75rem] font-semibold leading-[1.15] tracking-[-0.015em] text-balance text-sw-forest dark:text-sw-cream sm:text-[2rem]">
          {title}
          {accent ? (
            <>
              {' '}
              <span className="text-sw-olive dark:text-sw-lime">{accent}</span>
            </>
          ) : null}
        </h1>
        {sub ? (
          <div className="mt-2 text-base leading-relaxed text-sw-muted [overflow-wrap:anywhere]">{sub}</div>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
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
  small = false,
}: {
  t: T
  iso: string | null | undefined
  open?: boolean
  dark?: boolean
  small?: boolean
}) {
  const label = ageLabel(t, iso)
  if (!label) return null
  const tone = urgencyTone(iso, open)
  const word =
    open && tone === 'danger'
      ? t('pharmv6.urgency.urgent')
      : open && tone === 'amber'
        ? t('pharmv6.urgency.waiting')
        : null
  if (dark) {
    return (
      <span className={cn(
        'ph-tag',
        small && 'ph-tag-sm',
        tone === 'danger'
          ? 'bg-destructive text-destructive-foreground'
          : tone === 'amber'
            ? 'bg-sw-lime text-sw-forest'
            : 'bg-white/12 text-sw-cream',
      )}>
        <span aria-hidden className={cn('size-1.5 rounded-full bg-current', tone === 'danger' && open && 'motion-safe:animate-pulse')} />
        {word ? `${word} · ` : ''}
        {label}
      </span>
    )
  }
  return (
    <TagPill tone={toneToTag(tone)} small={small} className="tabular-nums">
      {word ? `${word} · ` : ''}
      {label}
    </TagPill>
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

// SkeletonRows: shared primitive, hero variant (audit A-27).
export function SkeletonRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return <SharedSkeletonRows label={label} rows={rows} variant="hero" />
}

/**
 * Stock level bar. Scale is honest and labelled by the caller: full =
 * 4× the low-stock threshold, so a low bar really means low. Grey
 * track, dark fill (shot progress language).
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
  return (
    <ProgressTrack
      value={pct}
      label={label}
      tone={quantity === 0 ? 'bad' : quantity <= threshold ? 'warn' : undefined}
    />
  )
}

/** Labelled mini bar chart from real values; max bar gold, rest emerald. */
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
          <span className="max-w-full truncate text-xs font-bold tabular-nums text-sw-forest dark:text-sw-cream">
            {format ? format(v) : v}
          </span>
          <div
            className={cn(
              'w-full rounded-t-lg rounded-b transition-[height] duration-200 ease-out motion-reduce:transition-none',
              v === max && v > 0 ? 'bg-[#c6922a]' : 'bg-sw-forest dark:bg-[#3f7a68]',
            )}
            style={{ height: `${Math.max(v > 0 ? 8 : 3, (v / max) * 68)}%` }}
          />
          {rowLabels?.[i] ? (
            <span className="max-w-full truncate text-xs font-semibold text-sw-muted">{rowLabels[i]}</span>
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
