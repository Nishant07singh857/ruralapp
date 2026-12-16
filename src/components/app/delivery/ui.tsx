'use client'

// Shared Clevaro presentation primitives for the delivery surfaces only.
// Status is always word + colour, never colour alone.

import * as React from 'react'

export const cardClass =
  'rounded-[1.75rem] border border-sw-hairline bg-sw-card p-5 sm:p-6'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

/** Press feedback for raw buttons/links (Button primitive has its own). */
export const pressClass =
  'motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:active:scale-[0.98]'

/** Secondary pill action (48px), thumb-safe. */
export const pillOutlineClass = `inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 text-base font-semibold text-sw-forest hover:bg-sw-sage ${pressClass} ${focusRing}`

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
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold ${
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
      <span className="min-w-0 text-base text-sw-muted">{label}</span>
      <span
        className={`shrink-0 text-end tabular-nums text-sw-ink ${
          strong ? 'text-xl font-semibold text-sw-forest' : 'text-base font-semibold'
        }`}
      >
        {children}
      </span>
    </div>
  )
}
