'use client'

// Theme owner (audit A-02): one place decides light/dark.
// Resolution order: explicit user choice ('swasth-theme' in
// localStorage, written when a toggle is tapped) → a persisted dark
// choice in the app store ('swasth-store') → the OS
// prefers-color-scheme (enableSystem) → defaultTheme. Until the user
// taps a toggle, the system preference is followed live.
// A blocking inline script runs before the page content paints, so
// there is no light flash for dark users; it also applies the
// large-text class pre-paint (audit A-01). CSP allows 'unsafe-inline'
// scripts (next.config.ts). The zustand store theme is kept in sync
// so every existing toggle icon (public/auth/topbar) stays truthful.

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { applyLargeTextPreference } from '@/lib/offline/display-prefs'

type Theme = 'light' | 'dark' | 'system'

interface ThemeProviderProps {
  children: React.ReactNode
  attribute?: string
  defaultTheme?: Theme
  enableSystem?: boolean
  disableTransitionOnChange?: boolean
}

const STORAGE_KEY = 'swasth-theme'

// Runs during HTML parsing, before first paint of the content below
// it. Keep it dependency-free and in sync with the resolution below.
const PRE_PAINT_SCRIPT = `(function(){try{var d=document.documentElement;var t=localStorage.getItem('${STORAGE_KEY}');if(t!=='dark'&&t!=='light'){try{var s=JSON.parse(localStorage.getItem('swasth-store')||'null');if(s&&s.state&&s.state.theme==='dark')t='dark';}catch(e){}}if(t!=='dark'&&t!=='light'){t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}d.classList.toggle('dark',t==='dark');d.style.colorScheme=t;if(localStorage.getItem('swasth-large-text')==='1')d.classList.add('large-text');}catch(e){}})();`

function explicitTheme(): 'light' | 'dark' | null {
  try {
    const t = localStorage.getItem(STORAGE_KEY)
    return t === 'dark' || t === 'light' ? t : null
  } catch {
    return null
  }
}

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyTheme(theme: 'light' | 'dark') {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

export function ThemeProvider({
  children,
  defaultTheme = 'light',
  enableSystem = false,
}: ThemeProviderProps) {
  const storeTheme = useAppStore((s) => s.theme)
  const setStoreTheme = useAppStore((s) => s.setTheme)
  // First effect run resolves system/explicit and syncs the store;
  // later store changes are user toggles and become the explicit choice.
  const resolvedRef = React.useRef(false)
  // Last theme applied by resolution/system-follow, so the toggle
  // effect below can tell a user tap apart from our own sync.
  const lastAppliedRef = React.useRef<'light' | 'dark' | null>(null)
  const toggleEffectSeenRef = React.useRef(false)

  React.useEffect(() => {
    // Persisted lang/theme land after hydration (see app-store
    // skipHydration) so first client render matches SSR HTML.
    void useAppStore.persist.rehydrate()
    applyLargeTextPreference()
    const explicit = explicitTheme()
    const resolved =
      explicit ??
      (storeTheme === 'dark'
        ? 'dark'
        : enableSystem
          ? systemTheme()
          : defaultTheme === 'dark'
            ? 'dark'
            : 'light')
    applyTheme(resolved)
    lastAppliedRef.current = resolved
    if (resolved !== storeTheme) setStoreTheme(resolved)
    resolvedRef.current = true

    if (explicit || !enableSystem) return
    // No explicit choice yet: follow OS changes live.
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      if (explicitTheme()) return
      const next = mq.matches ? 'dark' : 'light'
      applyTheme(next)
      lastAppliedRef.current = next
      useAppStore.getState().setTheme(next)
    }
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
    // Mount-only resolution; storeTheme is read once on purpose.
  }, [])

  React.useEffect(() => {
    // Skip the mount run: its closure still holds the pre-resolution
    // store theme and would persist it as an explicit choice.
    if (!toggleEffectSeenRef.current) {
      toggleEffectSeenRef.current = true
      return
    }
    // Read the live store value, not the closure: StrictMode's
    // double-effect pass in dev replays this with a stale theme.
    const current = useAppStore.getState().theme
    if (!resolvedRef.current || current === lastAppliedRef.current) return
    lastAppliedRef.current = current
    // A toggle somewhere changed the store: that is now the explicit
    // choice, persisted so the pre-paint script honours it next load.
    try {
      localStorage.setItem(STORAGE_KEY, current)
    } catch {
      // storage unavailable: theme still applies for this session
    }
    applyTheme(current)
  }, [storeTheme])

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: PRE_PAINT_SCRIPT }} />
      {children}
    </>
  )
}

export function useTheme() {
  const theme = useAppStore((s) => s.theme)
  const setStoreTheme = useAppStore((s) => s.setTheme)
  const setTheme = React.useCallback(
    (t: Theme) => {
      const resolved = t === 'system' ? systemTheme() : t
      try {
        if (t === 'system') localStorage.removeItem(STORAGE_KEY)
        else localStorage.setItem(STORAGE_KEY, t)
      } catch {
        // ignore: session-only theme
      }
      applyTheme(resolved)
      setStoreTheme(resolved)
    },
    [setStoreTheme]
  )
  const toggleTheme = React.useCallback(
    () => setTheme(theme === 'dark' ? 'light' : 'dark'),
    [setTheme, theme]
  )
  return { theme, setTheme, toggleTheme }
}
