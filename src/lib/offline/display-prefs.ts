'use client'

import * as React from 'react'

/**
 * Large-text mode: persisted in localStorage, applied as `html.large-text`
 * (see globals-base.css — scales the root font size so rem-based UI grows).
 * Applied pre-paint by the ThemeProvider inline script and re-applied on
 * mount by ThemeProvider, so every surface (public/auth/panels) honours it
 * (audit A-01). Toggle reachable via design/large-text-toggle.tsx.
 */

const STORAGE_KEY = 'swasth-large-text'
export const LARGE_TEXT_EVENT = 'swasth:large-text-changed'

export function isLargeTextEnabled(): boolean {
  // Zero-learning default (papa: "jo insan ko app nahi chalne aata hai unke
  // liye hai"): big text is ON by default; only an explicit opt-out ('0',
  // set by the toggle) turns it off. First visit = readable, no hunting
  // for a settings switch.
  if (typeof window === 'undefined') return true
  try {
    return localStorage.getItem(STORAGE_KEY) !== '0'
  } catch {
    return true
  }
}

export function applyLargeTextPreference(): boolean {
  const enabled = isLargeTextEnabled()
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('large-text', enabled)
  }
  return enabled
}

export function setLargeText(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // storage unavailable (private mode): still apply for this session
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('large-text', enabled)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LARGE_TEXT_EVENT, { detail: { enabled } }))
  }
}

export function useLargeText(): { enabled: boolean; toggle: () => void; setEnabled: (v: boolean) => void } {
  // Initialise from storage/class synchronously so aria-pressed is
  // truthful on first render (default ON, explicit opt-out only).
  const [enabled, setEnabledState] = React.useState<boolean>(() => isLargeTextEnabled())
  React.useEffect(() => {
    setEnabledState(applyLargeTextPreference())
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled: boolean }>).detail
      setEnabledState(detail?.enabled ?? isLargeTextEnabled())
    }
    window.addEventListener(LARGE_TEXT_EVENT, handler)
    return () => window.removeEventListener(LARGE_TEXT_EVENT, handler)
  }, [])
  const setEnabled = React.useCallback((v: boolean) => setLargeText(v), [])
  const toggle = React.useCallback(() => setLargeText(!isLargeTextEnabled()), [])
  return { enabled, toggle, setEnabled }
}
