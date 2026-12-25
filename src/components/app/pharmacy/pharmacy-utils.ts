'use client'

// Pharmacy panel fix round (2026-12-25): shared primitives for the
// honesty-list fixes — in-flight double-tap guards, form draft
// autosave, and the pharmacy-scoped large-text preference.
// Drafts NEVER hold OTPs/passwords; the assisted-order draft (patient
// phone = PHI) lives in sessionStorage only and both draft prefixes
// are wiped on logout (src/lib/client-session.ts).

import * as React from 'react'

/**
 * Synchronous in-flight guard. `disabled={busy}` alone is not enough:
 * two taps in the same tick both fire before React re-renders with
 * the disabled state, so the action went out twice. acquire() flips
 * a ref immediately; the second caller is turned away.
 * Keyed so independent rows (orders, quarantine) don't block each
 * other, while the same row/action can never double-fire.
 */
export function useInFlightGuard() {
  const held = React.useRef<Set<string>>(new Set())
  return React.useMemo(
    () => ({
      acquire(key = 'default'): boolean {
        if (held.current.has(key)) return false
        held.current.add(key)
        return true
      },
      release(key = 'default') {
        held.current.delete(key)
      },
    }),
    [],
  )
}

export const PH_DRAFT_PREFIX = 'swasth-ph-draft:'

interface DraftEnvelope<T> {
  savedAt: number
  data: T
}

function storage(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage
  } catch {
    return null
  }
}

export function saveDraft<T>(kind: 'local' | 'session', key: string, data: T) {
  const s = storage(kind)
  if (!s) return
  try {
    const envelope: DraftEnvelope<T> = { savedAt: Date.now(), data }
    s.setItem(PH_DRAFT_PREFIX + key, JSON.stringify(envelope))
  } catch {
    // Quota/private mode: draft is best-effort, never block the form.
  }
}

export function loadDraft<T>(kind: 'local' | 'session', key: string, maxAgeMs: number): T | null {
  const s = storage(kind)
  if (!s) return null
  try {
    const raw = s.getItem(PH_DRAFT_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DraftEnvelope<T>
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > maxAgeMs) {
      s.removeItem(PH_DRAFT_PREFIX + key)
      return null
    }
    return parsed.data
  } catch {
    return null
  }
}

export function clearDraft(kind: 'local' | 'session', key: string) {
  try {
    storage(kind)?.removeItem(PH_DRAFT_PREFIX + key)
  } catch {
    // ignore
  }
}

/** Pharmacy-scoped large text (Settings toggle). Visual density is
 *  the owner's exact reference size by default; this is opt-in only
 *  and scales type inside .ph-sec/.ph-board via pharmacy.css. */
export const PH_LARGE_TEXT_KEY = 'swasth-ph-large-text'
const PH_LARGE_TEXT_EVENT = 'swasth-ph-large-text-change'

export function readPhLargeText(): boolean {
  try {
    return window.localStorage.getItem(PH_LARGE_TEXT_KEY) === '1'
  } catch {
    return false
  }
}

export function writePhLargeText(on: boolean) {
  try {
    if (on) window.localStorage.setItem(PH_LARGE_TEXT_KEY, '1')
    else window.localStorage.removeItem(PH_LARGE_TEXT_KEY)
  } catch {
    // session-only fallback still applies via the event below
  }
  window.dispatchEvent(new CustomEvent(PH_LARGE_TEXT_EVENT, { detail: on }))
}

export function usePhLargeText(): boolean {
  const [on, setOn] = React.useState(false)
  React.useEffect(() => {
    setOn(readPhLargeText())
    const onEvent = (e: Event) => setOn(Boolean((e as CustomEvent).detail))
    const onStorage = (e: StorageEvent) => {
      if (e.key === PH_LARGE_TEXT_KEY) setOn(readPhLargeText())
    }
    window.addEventListener(PH_LARGE_TEXT_EVENT, onEvent)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(PH_LARGE_TEXT_EVENT, onEvent)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  return on
}
