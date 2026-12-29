'use client'

import * as React from 'react'
import { Search, X } from 'lucide-react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { navShortcutTarget, type ListSort } from '@/lib/list-tools'
import { useT } from '@/components/app/common/use-t'

export interface ListToolbarProps {
  query: string
  onQuery: (q: string) => void
  status?: string
  onStatus?: (s: string) => void
  statuses?: string[]
  sort: ListSort
  onSort: (s: ListSort) => void
  count: number
  total: number
  placeholder?: string
}

/** Search / status filter / sort bar over already-loaded data. */
export function ListToolbar(p: ListToolbarProps) {
  const t = useT()
  // Status options arrive as raw enums; translate via the existing
  // per-domain status keys where one exists, else show the enum
  // spaced out (never a raw i18n key).
  const statusLabel = (s: string) => {
    for (const prefix of ['order.status.', 'appt.status.', 'lab.status.', 'delivery.status.', 'req.status.', 'support.status.']) {
      const label = t(prefix + s)
      if (label !== prefix + s) return label
    }
    return s.replaceAll('_', ' ')
  }
  return (
    <div className="parcha flex flex-wrap items-center gap-2 px-4 py-2.5" role="search">
      <label className="flex min-w-48 flex-[1_1_100%] items-center gap-2 rounded-full px-2 outline-none transition-shadow focus-within:ring-[3px] focus-within:ring-sw-olive/50 min-[600px]:flex-1">
        <Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="sr-only">{t('common.search')} (/)</span>
        <input
          data-list-search
          type="search"
          value={p.query}
          onChange={(e) => p.onQuery(e.target.value)}
          placeholder={p.placeholder ?? `${t('common.search')}…  ( / )`}
          className="min-h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        />
        {p.query ? (
          <button
            type="button"
            aria-label={t('v6.doc.common.clearSearch')}
            onClick={() => p.onQuery('')}
            className="flex size-12 shrink-0 items-center justify-center rounded-full text-sw-muted outline-none hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </label>
      {p.statuses && p.onStatus && (
        <label className="flex items-center gap-1 text-sm font-semibold">
          {t('lab.status')}
          <select
            value={p.status ?? 'all'}
            onChange={(e) => p.onStatus!(e.target.value)}
            className="min-h-12 max-w-full rounded-2xl border border-input bg-card px-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            <option value="all">{t('appt.all')}</option>
            {p.statuses.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </select>
        </label>
      )}
      <label className="flex items-center gap-1 text-sm font-semibold">
        {t('pat.sortBy')}
        <select
          value={p.sort}
          onChange={(e) => p.onSort(e.target.value as ListSort)}
          className="min-h-12 max-w-full rounded-2xl border border-input bg-card px-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          <option value="newest">{t('pharmv6.customers.sortRecent')}</option>
          <option value="oldest">{t('pro.sort.oldest')}</option>
          <option value="name">{t('profile.name')}</option>
        </select>
      </label>
      {p.total > 0 ? (
        <span className="ms-auto text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {p.count === p.total ? p.total : `${p.count} / ${p.total}`}
        </span>
      ) : null}
    </div>
  )
}

const BAR_FILLS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)']

/** Labelled horizontal bars (chart-1..4 tokens) — value in words too.
 *  Capped at top-5 + summed Other, same rule as the admin pie. */
export function ListBarChart({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  const t = useT()
  if (data.length === 0) return null
  // Merge same-label rows first: callers may pass an already-capped
  // series containing "Other", and capping again produced a second
  // "Other" row + duplicate React keys (part C bugs 3/5).
  const merged = [...data.reduce((m, d) => m.set(d.label, (m.get(d.label) ?? 0) + d.value), new Map<string, number>())]
    .map(([label, value]) => ({ label, value }))
  const sorted = merged.sort((a, b) => b.value - a.value)
  const otherLabel = t('chart.other')
  const capped = sorted.length <= 5
    ? sorted
    : (() => {
        const top = sorted.slice(0, 5).map((d) => ({ ...d }))
        const rest = sorted.slice(5).reduce((sum, d) => sum + d.value, 0)
        const existing = top.find((d) => d.label === otherLabel)
        if (existing) existing.value += rest
        else top.push({ label: otherLabel, value: rest })
        return top
      })()
  const max = Math.max(...capped.map((d) => d.value), 1)
  return (
    <section className="parcha rounded-[16px] px-5 py-4" aria-label={title}>
      <h3 className="aangan-rule mb-3 text-base font-semibold">{title}</h3>
      <ul className="space-y-2">
        {capped.map((d, i) => (
          <li key={d.label} className="flex items-center gap-2 text-sm">
            <span className="w-28 shrink-0 truncate font-semibold sm:w-36" title={d.label.replaceAll('_', ' ')}>{d.label.replaceAll('_', ' ')}</span>
            <span className="h-4 flex-1 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full"
                style={{ width: `${Math.round((d.value / max) * 100)}%`, background: BAR_FILLS[i % BAR_FILLS.length] }}
              />
            </span>
            <span className="w-10 shrink-0 text-end tabular-nums">{d.value}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Keyboard shortcuts: `/` search, `?` help, `g`+key navigation.
 * Inert while typing in a field.
 */
export function KeyboardShortcuts() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const [helpOpen, setHelpOpen] = React.useState(false)
  const pendingG = React.useRef(0)
  const dialogRef = React.useRef<HTMLDivElement>(null)
  const returnFocusRef = React.useRef<HTMLElement | null>(null)

  React.useEffect(() => {
    if (!helpOpen) return
    returnFocusRef.current = document.activeElement as HTMLElement | null
    const node = dialogRef.current
    node?.querySelector<HTMLElement>('button')?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !node) return
      const focusable = Array.from(
        node.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabIndex]:not([tabIndex="-1"])'),
      ).filter((el) => !el.hasAttribute('disabled'))
      if (focusable.length === 0) { e.preventDefault(); return }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      returnFocusRef.current?.focus?.()
    }
  }, [helpOpen])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '/') {
        const input = document.querySelector<HTMLInputElement>('[data-list-search]')
        if (input) { e.preventDefault(); input.focus() }
        return
      }
      if (e.key === '?') { setHelpOpen((v) => !v); return }
      if (e.key === 'Escape') { setHelpOpen(false); return }
      const now = Date.now()
      if (e.key.toLowerCase() === 'g') { pendingG.current = now; return }
      if (now - pendingG.current < 900) {
        pendingG.current = 0
        const target = navShortcutTarget(session?.role, e.key)
        if (target) { e.preventDefault(); setView(target as ViewKey) }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [session?.role, setView])

  if (!helpOpen) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('a11y.shortcuts.title')}
      onClick={() => setHelpOpen(false)}
    >
      <div ref={dialogRef} className="parcha max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto px-5 py-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="aangan-rule mb-3 text-lg font-semibold">{t('a11y.shortcuts.title')}</h2>
        <ul className="space-y-2 text-base leading-relaxed">
          <li><kbd className="font-bold">/</kbd> — {t('a11y.shortcuts.search')}</li>
          <li><kbd className="font-bold">g</kbd> + <kbd className="font-bold">h</kbd> — {t('a11y.shortcuts.home')}</li>
          <li><kbd className="font-bold">g</kbd> + <kbd className="font-bold">o</kbd> — {t('a11y.shortcuts.orders')}</li>
          <li><kbd className="font-bold">g</kbd> + <kbd className="font-bold">a</kbd> — {t('a11y.shortcuts.appts')}</li>
          <li><kbd className="font-bold">?</kbd> — {t('a11y.shortcuts.help')} · <kbd className="font-bold">Esc</kbd> — {t('common.close')}</li>
        </ul>
        <button
          type="button"
          autoFocus
          onClick={() => setHelpOpen(false)}
          className="pressable mt-4 min-h-12 w-full rounded-full bg-primary font-semibold text-primary-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
        >
          {t('common.close')}
        </button>
      </div>
    </div>
  )
}
