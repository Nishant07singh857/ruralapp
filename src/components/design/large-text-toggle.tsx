'use client'

// LargeTextToggle — large-text switch reachable on public, auth and
// panel chrome (audit A-01: it used to exist only in the patient
// mobile "More" sheet). 48px icon pill matching the theme toggle;
// label arrives translated (t('a11y.largeText')). State lives in
// display-prefs (localStorage + html.large-text, applied pre-paint
// by the ThemeProvider script and on mount everywhere).

import * as React from 'react'
import { Type } from 'lucide-react'

import { cn } from '@/lib/utils'
import { useLargeText } from '@/lib/offline/display-prefs'

export function LargeTextToggle({
  label,
  className,
}: {
  label: string
  className?: string
}) {
  const { enabled, toggle } = useLargeText()
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={enabled}
      title={label}
      className={cn(
        'pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-input bg-sw-card text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
        enabled && 'bg-sw-sage ring-2 ring-sw-olive/70 dark:bg-white/15',
        className
      )}
    >
      <Type className="h-5 w-5" aria-hidden />
    </button>
  )
}
