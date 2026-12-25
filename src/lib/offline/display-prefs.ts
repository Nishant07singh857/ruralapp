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
  // Standard text size is the default for fresh visitors (re-audit
  // 2026-12-24: large-by-default inflated every page ~25% and read as
  // broken sizing). Large text is an explicit opt-in: only a stored
  // '1' (set by the toggle) turns it on, and that choice persists.
  if (typeof window === 'undefined') return false
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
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
  // Start at the server-rendered default (off) and sync from storage
  // in the effect below: reading localStorage in the initializer made
  // aria-pressed differ from the SSR HTML (hydration mismatch).
  const [enabled, setEnabledState] = React.useState<boolean>(false)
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
