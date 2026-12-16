'use client'

import * as React from 'react'
import { ArrowRight, RefreshCw, Search } from 'lucide-react'
import { Eyebrow } from '@/components/design/eyebrow'
import { Input } from '@/components/ui/input'

/**
 * Wave 3 doctor-side presentation helpers (Clevaro system, same pattern
 * as patient/home.tsx). Presentation only — no data, no handlers beyond
 * the callbacks callers pass in.
 */

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

export const cardClass =
  'rounded-[22px] border border-sw-hairline bg-sw-card p-[18px] sm:p-5'

/** Tappable ledger row / card. */
export const rowButtonClass = `w-full rounded-[20px] border border-sw-hairline bg-sw-card p-4 text-start hover:border-sw-olive/50 hover:bg-sw-sage transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.99] ${focusRing}`

/** Secondary pill action (48px). Primary actions use ArrowButton (56px). */
export const pillButtonClass = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-extrabold text-sw-forest hover:bg-sw-sage transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 ${focusRing}`

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

/** Page head: ✦ eyebrow, big headline (accent word in olive), sub, actions. */
export function PageHead({
  eyebrow,
  title,
  accent,
  sub,
  children,
}: {
  eyebrow: string
  title: React.ReactNode
  accent?: string
  sub?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <Eyebrow className="text-[13px] font-extrabold">{eyebrow}</Eyebrow>
        <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
          {title}
          {accent ? (
            <>
              {' '}
              <span className="text-sw-olive">{accent}</span>
            </>
          ) : null}
        </h1>
        {sub ? (
          <p className="mt-2 max-w-2xl text-base leading-relaxed text-sw-muted">
            {sub}
          </p>
        ) : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  )
}

export function RefreshPill({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`${pillButtonClass} group min-w-12`}>
      <RefreshCw className="size-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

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
        <h2 className="text-xl font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">{title}</h2>
        {caption ? <p className="mt-1 text-base text-sw-muted">{caption}</p> : null}
      </div>
      {onViewAll && viewAllLabel ? (
        <button
          type="button"
          onClick={onViewAll}
          className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-extrabold text-sw-forest hover:bg-sw-sage transition-[color,background-color,border-color,transform] duration-200 ease-out motion-safe:active:scale-[0.99] ${focusRing}`}
        >
          {viewAllLabel}
          <ArrowRight className="size-5 rtl:-scale-x-100" aria-hidden />
        </button>
      ) : null}
    </div>
  )
}

/**
 * Status pill: word + dot, never colour alone. Tones stay inside the
 * Clevaro palette; lime is a filled chip with forest text (AA), never
 * body text on cream. Destructive keeps the semantic red (6.12:1).
 */
const STATUS_TONES: Record<string, string> = {
  SCHEDULED: 'bg-sw-sage text-sw-forest',
  CONFIRMED: 'bg-sw-mint text-sw-forest',
  IN_PROGRESS: 'bg-sw-lime text-sw-forest',
  COMPLETED: 'bg-sw-forest text-sw-cream',
  VERIFIED: 'bg-sw-forest text-sw-cream',
  ACTIVE: 'bg-sw-lime text-sw-forest',
  UPLOADED: 'bg-sw-sage text-sw-forest',
  PENDING: 'bg-sw-sage text-sw-forest',
  CANCELLED: 'bg-sw-sage text-sw-muted',
  EXPIRED: 'bg-sw-sage text-sw-muted',
  NO_SHOW: 'bg-destructive/10 text-destructive',
  REJECTED: 'bg-destructive/10 text-destructive',
  FAILED: 'bg-destructive/10 text-destructive',
  PAST_DUE: 'bg-destructive/10 text-destructive',
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const tone = STATUS_TONES[status] || 'bg-sw-sage text-sw-forest'
  return (
    <span
      className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-extrabold whitespace-nowrap ${tone}`}
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-current" />
      {label || status.replace(/_/g, ' ')}
    </span>
  )
}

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
  return (
    <div className={`relative ${className}`}>
      <Search
        className="pointer-events-none absolute start-5 top-1/2 size-5 -translate-y-1/2 text-sw-olive"
        aria-hidden
      />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="ps-12 pe-16"
      />
      <span aria-hidden className="pointer-events-none absolute end-2 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-sw-lime text-lg font-extrabold text-sw-forest">↗</span>
    </div>
  )
}

export interface LedgerRxItem {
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
  items,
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
  const cols = labels.frequency
    ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'
    : 'md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'
  return (
    <div className="overflow-hidden rounded-[20px] border border-sw-hairline">
      <div
        aria-hidden
        className={`hidden gap-4 border-b border-sw-hairline bg-sw-sage px-4 py-2.5 text-[13px] font-extrabold uppercase tracking-[0.08em] text-sw-muted md:grid ${cols}`}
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
                  {it.medicineName}
                </p>
                {it.strength ? <p className="text-sm text-sw-muted">{it.strength}</p> : null}
                {it.instructions ? (
                  <p className="mt-0.5 text-sm text-sw-muted">{it.instructions}</p>
                ) : null}
              </div>
              <span className="shrink-0 rounded-full bg-sw-sage px-3 py-1 text-[13px] font-extrabold text-sw-forest tabular-nums md:hidden">
                {labels.qty} {it.quantity ?? '—'}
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
              {it.quantity ?? '—'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
