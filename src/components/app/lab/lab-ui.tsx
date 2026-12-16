'use client'

// Shared Clevaro presentation pieces for the lab screens (Wave 3).
// Presentation only — no data, state or API logic lives here.

import * as React from 'react'
import { ArrowUpRight, RefreshCw, ShieldAlert } from 'lucide-react'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

export const cardClass =
  'rounded-[1.375rem] border border-sw-hairline bg-sw-card p-5 text-sw-ink sm:p-6'

export const heroClass = 'rounded-[1.75rem] bg-sw-mint p-5 text-sw-ink sm:p-8'

export const inputClass =
  'min-h-14 w-full rounded-full border border-sw-hairline bg-sw-card px-5 text-base text-sw-ink placeholder:text-sw-muted ' +
  focusRing

export const labelClass = 'mb-1.5 block text-base font-bold text-sw-forest'

export const pillOutlineClass =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-base font-bold text-sw-forest hover:bg-sw-sage motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ' +
  focusRing

export const pillForestClass =
  'inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-sw-forest px-5 text-base font-bold text-sw-cream hover:bg-sw-forest-deep motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ' +
  focusRing

const STATUS_TONES: Record<string, string> = {
  BOOKED: 'bg-sw-sage text-sw-forest',
  SAMPLE_COLLECTED: 'bg-sw-mint text-sw-forest',
  PROCESSING: 'bg-sw-mint text-sw-forest',
  REPORT_READY: 'bg-sw-lime text-sw-forest',
  DELIVERED: 'bg-sw-forest text-sw-cream',
  CANCELLED: 'border border-sw-hairline bg-sw-card text-sw-muted',
}

/** Status pill — colour is a hint only; the label always carries meaning. */
export function StatusPill({ status, label }: { status: string; label: string }) {
  return (
    <span
      className={`inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold whitespace-nowrap ${
        STATUS_TONES[status] || 'bg-sw-sage text-sw-forest'
      }`}
    >
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full bg-current opacity-70 ${
          status === 'PROCESSING' ? 'motion-safe:animate-pulse' : ''
        }`}
      />
      {label}
    </span>
  )
}

export function RefreshPill({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={`${pillOutlineClass} group min-w-12`}>
      <RefreshCw className="h-5 w-5 motion-safe:transition-transform motion-safe:group-active:rotate-180" aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

/** Licence block — calm, unmistakable, never colour-only. */
export function LicenceAlert({ reason, detail }: { reason: string; detail: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-[1.375rem] border border-sw-hairline bg-sw-card p-5 text-sw-ink"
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
      className={`group flex min-h-36 w-full flex-col rounded-[1.375rem] border p-5 text-start motion-safe:hover:-translate-y-0.5 motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98] ${focusRing} ${
        active
          ? 'border-sw-forest bg-sw-forest text-sw-cream'
          : 'border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage'
      }`}
    >
      <span className="flex w-full items-start justify-between gap-2">
        <span className="text-[34px] font-bold leading-none tracking-tight tabular-nums">{value}</span>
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
