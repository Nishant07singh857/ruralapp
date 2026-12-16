'use client'

import * as React from 'react'
import { Moon, Search, Sun } from 'lucide-react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import {
  defaultModeForRole, parseUiMode, proNavTarget, uiModeStorageKey,
  type ProSort, type UiMode,
} from '@/lib/ui-mode'
import { cn } from '@/lib/utils'

const MODE_EVENT = 'swasth-ui-mode-change'

function readMode(userId: string | undefined, role: string | undefined): UiMode {
  try {
    return parseUiMode(localStorage.getItem(uiModeStorageKey(userId))) ?? defaultModeForRole(role)
  } catch {
    return defaultModeForRole(role)
  }
}

/**
 * Simple (zero-learning) vs Pro (dense, skilled) mode. Persisted per
 * user/device in localStorage; every mounted panel syncs via a window
 * event. Sets `html.mode-pro` + `data-ui-mode` so CSS density applies
 * app-wide. Dark "raat" stays the store theme toggle (topbar + here).
 */
export function useUiMode() {
  const session = useAppStore((s) => s.session)
  const userId = session?.userId
  const role = session?.role
  const [mode, setModeState] = React.useState<UiMode>(() => defaultModeForRole(role))

  React.useEffect(() => { setModeState(readMode(userId, role)) }, [userId, role])

  React.useEffect(() => {
    const onChange = () => setModeState(readMode(userId, role))
    window.addEventListener(MODE_EVENT, onChange)
    return () => window.removeEventListener(MODE_EVENT, onChange)
  }, [userId, role])

  React.useEffect(() => {
    document.documentElement.classList.toggle('mode-pro', mode === 'pro')
    document.documentElement.dataset.uiMode = mode
  }, [mode])

  const setMode = React.useCallback((next: UiMode) => {
    try { localStorage.setItem(uiModeStorageKey(userId), next) } catch { /* private mode */ }
    setModeState(next)
    window.dispatchEvent(new Event(MODE_EVENT))
  }, [userId])

  return { mode, isPro: mode === 'pro', setMode }
}

/** Segmented Simple/Pro toggle + raat (dark) toggle. Words, never icon-only. */
export function ModeToggle({ className }: { className?: string }) {
  const { mode, setMode } = useUiMode()
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const dark = theme === 'dark'
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div
        role="group"
        aria-label="App mode: Simple or Pro"
        className="flex rounded-full border border-border bg-card p-1"
      >
        {(['simple', 'pro'] as UiMode[]).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              'pressable min-h-12 rounded-full px-4 text-sm font-semibold capitalize',
              mode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground',
            )}
          >
            {m === 'simple' ? 'Simple' : 'Pro'}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={dark}
        aria-label={dark ? 'Raat (dark) mode on — switch to day' : 'Switch to raat (dark) mode'}
        title={dark ? 'Day mode' : 'Raat (dark) mode'}
        onClick={() => setTheme(dark ? 'light' : 'dark')}
        className="pressable flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border bg-card text-foreground"
      >
        {dark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
        <span className="sr-only">{dark ? 'Day' : 'Raat'}</span>
      </button>
    </div>
  )
}

export interface ProToolbarProps {
  query: string
  onQuery: (q: string) => void
  status?: string
  onStatus?: (s: string) => void
  statuses?: string[]
  sort: ProSort
  onSort: (s: ProSort) => void
  count: number
  total: number
  placeholder?: string
}

/** Pro-only search / status filter / sort bar over already-loaded data. */
export function ProToolbar(p: ProToolbarProps) {
  return (
    <div className="parcha flex flex-wrap items-center gap-2 px-4 py-2.5" role="search">
      <label className="flex min-w-48 flex-1 items-center gap-2">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="sr-only">Search (press /)</span>
        <input
          data-pro-search
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          placeholder={p.placeholder ?? 'Search…  ( / )'}
          className="min-h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      {p.statuses && p.onStatus && (
        <label className="flex items-center gap-1 text-sm font-semibold">
          Status
          <select
            value={p.status ?? 'all'}
            onChange={(e) => p.onStatus!(e.target.value)}
            className="min-h-12 max-w-full rounded-full border border-border bg-card px-3 text-base"
          >
            <option value="all">All</option>
            {p.statuses.map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1 text-sm font-semibold">
        Sort
        <select
          value={p.sort}
          onChange={(e) => p.onSort(e.target.value as ProSort)}
          className="min-h-12 max-w-full rounded-full border border-border bg-card px-3 text-base"
        >
          <option value="newest">Newest</option>
          <option value="oldest">Oldest</option>
          <option value="name">Name</option>
        </select>
      </label>
      <span className="text-sm text-muted-foreground" aria-live="polite">{p.count} / {p.total}</span>
    </div>
  )
}

const BAR_FILLS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

/** Labelled horizontal bars (chart-1..5 tokens) — value in words too. */
export function ProBarChart({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  if (data.length === 0) return null
  const max = Math.max(...data.map((d) => d.value), 1)
  return (
    <section className="parcha px-4 py-3" aria-label={title}>
      <h3 className="aangan-rule mb-3 text-base font-semibold">{title}</h3>
      <ul className="space-y-2">
        {data.map((d, i) => (
          <li key={d.label} className="flex items-center gap-2 text-sm">
            <span className="w-36 shrink-0 truncate font-semibold">{d.label.replaceAll('_', ' ')}</span>
            <span className="h-4 flex-1 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.round((d.value / max) * 100)}%`, background: BAR_FILLS[i % BAR_FILLS.length] }}
              />
            </span>
            <span className="w-10 text-right tabular-nums">{d.value}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Pro keyboard shortcuts: `/` search, `?` help, `g`+key navigation.
 * Inert in Simple mode and while typing in a field.
 */
export function ProShortcuts() {
  const { isPro } = useUiMode()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const pendingG = React.useRef(0)

  React.useEffect(() => {
    if (!isPro) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '/') {
        const input = document.querySelector<HTMLInputElement>('[data-pro-search]')
        if (input) { e.preventDefault(); input.focus() }
        return
      }
      if (e.key === '?') { setHelpOpen((v) => !v); return }
      if (e.key === 'Escape') { setHelpOpen(false); return }
      const now = Date.now()
      if (e.key.toLowerCase() === 'g') { pendingG.current = now; return }
      if (now - pendingG.current < 900) {
        pendingG.current = 0
        const target = proNavTarget(session?.role, e.key)
        if (target) { e.preventDefault(); setView(target as ViewKey) }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isPro, session?.role, setView])

  if (!isPro || !helpOpen) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Pro keyboard shortcuts">
      <div className="parcha w-full max-w-sm px-5 py-4">
        <h2 className="aangan-rule mb-3 text-lg font-bold">Pro shortcuts</h2>
        <ul className="space-y-2 text-base">
          <li><kbd className="font-bold">/</kbd> — search this list</li>
          <li><kbd className="font-bold">g</kbd> then <kbd className="font-bold">h</kbd> — home / dashboard</li>
          <li><kbd className="font-bold">g</kbd> then <kbd className="font-bold">o</kbd> — orders</li>
          <li><kbd className="font-bold">g</kbd> then <kbd className="font-bold">a</kbd> — appointments / analytics</li>
          <li><kbd className="font-bold">?</kbd> — this help · <kbd className="font-bold">Esc</kbd> — close</li>
        </ul>
        <button
          type="button"
          onClick={() => setHelpOpen(false)}
          className="pressable mt-4 min-h-12 w-full rounded-full bg-primary font-semibold text-primary-foreground"
        >
          Samajh gaya (close)
        </button>
      </div>
    </div>
  )
}
