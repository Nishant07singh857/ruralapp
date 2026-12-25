'use client'

// Busy-aware refresh pill (panel audit 2026-12-25): the shared
// design/panel-primitives RefreshPill has no busy state, so a tap on
// a slow rural network feels dead and double-taps refetch. This
// panel-side version spins while loading, blocks duplicate taps and
// announces aria-busy. Same 48px pill look; label hidden on phones.

import * as React from 'react'
import { RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

export function RefreshPill({
  onClick,
  label,
  busy = false,
  className,
}: {
  onClick: () => void
  label: string
  busy?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-busy={busy || undefined}
      aria-label={label}
      className={cn(
        'group inline-flex min-h-12 w-12 shrink-0 items-center justify-center gap-2 rounded-full border border-input bg-sw-card text-base font-bold text-sw-forest transition-[color,background-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60 motion-safe:active:scale-[0.98] dark:text-sw-cream sm:w-auto sm:px-5',
        className,
      )}
    >
      <RefreshCw
        className={cn(
          'size-5',
          busy
            ? 'motion-safe:animate-spin'
            : 'motion-safe:transition-transform motion-safe:group-active:rotate-180',
        )}
        aria-hidden
      />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}
