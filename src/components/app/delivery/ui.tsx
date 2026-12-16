'use client'

// Shared Clevaro presentation primitives for the delivery surfaces only.
// Status is always word + colour, never colour alone.

import * as React from 'react'

export const cardClass =
  'rounded-[1.375rem] border border-sw-hairline bg-sw-card p-5 sm:p-6'

export const focusRing =
  'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50'

/** Press feedback for raw buttons/links (Button primitive has its own). */
export const pressClass =
  'motion-safe:transition-[color,background-color,transform,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-[0.98]'

/** Secondary pill action (48px), thumb-safe. */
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
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold ${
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
    <div className="flex gap-2.5" role="group" aria-label={label}>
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
          className={`h-16 w-14 shrink-0 rounded-2xl border-[1.5px] text-center text-2xl font-bold tabular-nums text-sw-forest caret-sw-forest outline-none transition-[border-color,background-color,box-shadow] duration-200 ease-out focus:border-sw-forest focus:shadow-[0_0_0_3px_var(--sw-mint)] ${
            d.trim()
              ? 'border-sw-olive bg-sw-sage'
              : 'border-sw-hairline bg-sw-card'
          }`}
        />
      ))}
    </div>
  )
}
