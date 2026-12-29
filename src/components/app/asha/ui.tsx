'use client'

// ASHA shared UI: bade akshar, tap ≥48px, ek primary per screen, Clevaro
// tokens (forest/lime/mint/cream) existing design system se. Night mode
// tokens se apne aap saaf; press motion sw-press (reduced-motion globals
// me band ho jata hai).

import * as React from 'react'
import { Check, CloudOff, Loader2, RefreshCw, TriangleAlert, Wifi, X } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import { cn } from '@/lib/utils'
import { PageHead as SharedPageHead, SkeletonRows as SharedSkeletonRows } from '@/components/design/panel-primitives'
import { EmptyState } from '@/components/design/states'
import { ASHA_QUEUE_EVENT, currentQueueOwnerUserId, filterQueueForUser, loadQueue } from './offline-queue'
import { syncQueue } from './asha-api'
import { normalizeResult, type AshaResult } from './types'

/** Load state hook: skeleton / error / data, retry ke saath. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = React.useState<T | null>(null)
  const [error, setError] = React.useState<unknown>(null)
  const [loading, setLoading] = React.useState(true)
  const loaderRef = React.useRef(loader)
  React.useEffect(() => { loaderRef.current = loader })

  const seqRef = React.useRef(0)
  const hasDataRef = React.useRef(false)
  const reload = React.useCallback(async () => {
    // Stale-response guard: a slow earlier load must never overwrite a
    // newer one (search typing / retry spam), and unmount is safe.
    // Reload keeps existing data on screen (no skeleton flash / scroll
    // loss); only the first load shows the skeleton.
    const seq = ++seqRef.current
    if (!hasDataRef.current) setLoading(true)
    setError(null)
    try {
      const next = await loaderRef.current()
      if (seqRef.current === seq) { hasDataRef.current = true; setData(next) }
    } catch (e) {
      if (seqRef.current === seq) setError(e)
    } finally {
      if (seqRef.current === seq) setLoading(false)
    }
  }, [])

  React.useEffect(() => { void reload() }, [reload, ...deps])
  return { data, error, loading, reload, setData }
}

// ScreenHead: shared PageHead primitive, asha variant (A-27).
export function ScreenHead(props: { eyebrow?: string; title: string; sub?: string }) {
  return <SharedPageHead variant="asha" {...props} />
}
export function LangPill() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const options: { code: Lang; labelKey: string }[] = [
    { code: 'hi', labelKey: 'asha.lang.hi' },
    { code: 'as', labelKey: 'asha.lang.as' },
    { code: 'en', labelKey: 'asha.lang.en' },
  ]
  return (
    <div className="min-w-0">
      <div
        role="group"
        aria-label={t('asha.lang.label')}
        className="inline-flex max-w-full flex-wrap gap-1 rounded-full border border-sw-hairline bg-sw-card p-1"
      >
        {options.map((opt) => {
          const active = lang === opt.code
          return (
            <button
              key={opt.code}
              type="button"
              aria-pressed={active}
              onClick={() => chooseLanguage(opt.code, setLang, false)}
              className={cn(
                'sw-press min-h-12 rounded-full px-4 text-lg font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50',
                active ? 'bg-sw-lime text-sw-forest' : 'text-sw-muted hover:bg-sw-sage',
              )}
            >
              {t(opt.labelKey)}
            </button>
          )
        })}
      </div>
      {lang === 'as' ? (
        <p className="mt-1.5 text-sm leading-snug text-sw-muted">{t('asha.lang.machineNote')}</p>
      ) : null}
    </div>
  )
}

/**
 * Sync sthiti hamesha dikhe (plan §4: chhupa na rahe). Queue khali +
 * online = halki si "sync hai" patti; baki item = bada banner + abhi
 * bhejo button. Online hote hi apne aap sync koshish.
 */
export function SyncBanner() {
  const t = useT()
  const [pending, setPending] = React.useState(0)
  const [online, setOnline] = React.useState(true)
  const [syncing, setSyncing] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [storageOk, setStorageOk] = React.useState(true)

  // Count is plaintext envelope metadata; loadQueue proves the
  // encrypted queue actually decrypts (and migrates a legacy plaintext
  // queue). A decrypt failure must surface, never read as "synced".
  const refresh = React.useCallback(() => {
    // Count sirf current ASHA ke bound item ka (shared phone: dusre
    // owner ke pending item is account ko dikhne bhi nahi chahiye).
    Promise.all([loadQueue(), currentQueueOwnerUserId()]).then(
      ([items, owner]) => {
        setPending(filterQueueForUser(items, owner).length)
        setStorageOk(true)
      },
      () => setStorageOk(false),
    )
  }, [])

  const trySync = React.useCallback(async () => {
    const own = filterQueueForUser(
      await loadQueue().catch(() => []),
      await currentQueueOwnerUserId(),
    )
    if (own.length === 0) { refresh(); return }
    setSyncing(true)
    setFailed(false)
    try {
      await syncQueue()
    } catch {
      setFailed(true)
    } finally {
      setSyncing(false)
      refresh()
    }
  }, [refresh])

  React.useEffect(() => {
    refresh()
    setOnline(navigator.onLine)
    const onOnline = () => { setOnline(true); void trySync() }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener(ASHA_QUEUE_EVENT, refresh)
    if (navigator.onLine) void trySync()
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener(ASHA_QUEUE_EVENT, refresh)
    }
  }, [refresh, trySync])

  if (!storageOk) {
    return (
      <p role="alert" className="rounded-card border border-destructive/40 bg-destructive/10 px-4 py-3 text-lg font-bold text-destructive">
        {t('common.error')}
      </p>
    )
  }
  if (pending === 0 && online) {
    return (
      <p className="flex items-center gap-2 text-base font-medium text-sw-muted" role="status">
        <Wifi className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden />
        {t('asha.sync.synced')}
      </p>
    )
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-card border border-sw-hairline bg-sw-sage px-4 py-3 dark:bg-sw-card"
    >
      <CloudOff className="h-6 w-6 shrink-0 text-sw-forest dark:text-sw-lime" aria-hidden />
      <p className="min-w-0 flex-1 text-lg font-semibold leading-snug text-sw-ink">
        {!online ? t('asha.sync.offline') : null}
        {pending > 0 ? (
          <span className="block">{t.plural('asha.sync.pending', pending)}</span>
        ) : null}
        {failed && online ? (
          <span className="block text-base font-medium text-destructive">{t('asha.sync.failed')}</span>
        ) : null}
      </p>
      {pending > 0 ? (
        <button
          type="button"
          disabled={syncing || !online}
          onClick={() => void trySync()}
          className="sw-press inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-sw-forest px-4 text-lg font-bold text-sw-lime outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 disabled:opacity-50"
        >
          <RefreshCw className={cn('h-5 w-5', syncing && 'motion-safe:animate-spin')} aria-hidden />
          {syncing ? t('asha.sync.syncing') : t('asha.sync.now')}
        </button>
      ) : null}
    </div>
  )
}

const RESULT_STYLES: Record<AshaResult, string> = {
  RED: 'bg-destructive text-destructive-foreground',
  YELLOW: 'bg-amber-400 text-amber-950',
  GREEN: 'bg-sw-forest text-sw-lime',
}

/** Rang + shabd dono (sirf rang par bharosa nahi, plan §4). */
export function ResultPill({ result, className }: { result: string | null | undefined; className?: string }) {
  const t = useT()
  const normalized = normalizeResult(result)
  if (!normalized) return null
  return (
    <span
      className={cn(
        'inline-flex min-h-12 shrink-0 items-center justify-center rounded-full px-3 py-1.5 text-base font-bold leading-tight',
        RESULT_STYLES[normalized],
        className,
      )}
    >
      {t(`asha.result.${normalized.toLowerCase()}`)}
    </span>
  )
}

// SkeletonList: shared SkeletonRows primitive, blocks variant (A-27).
export function SkeletonList({ rows = 3 }: { rows?: number }) {
  const t = useT()
  return <SharedSkeletonRows label={t('common.loading')} rows={rows} variant="blocks" />
}
export function ErrorBlock({ onRetry }: { onRetry: () => void }) {
  const t = useT()
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-sheet border border-destructive/30 bg-sw-card px-6 py-10 text-center"
    >
      <span aria-hidden className="flex size-16 items-center justify-center rounded-full bg-sw-sage text-destructive">
        <TriangleAlert className="h-8 w-8" />
      </span>
      <p className="text-xl font-bold text-sw-ink">{t('common.error')}</p>
      <p className="max-w-sm text-lg leading-snug text-sw-muted">{t('asha.errorBody')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="sw-press inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-6 text-lg font-bold text-sw-lime outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
      >
        <RefreshCw className="h-5 w-5" aria-hidden />
        {t('common.retry')}
      </button>
    </div>
  )
}

// Shared EmptyState primitive (re-audit 2B): one empty treatment for
// every panel; the old ASHA fork showed a Check ("done") for "nothing
// here". Body stays large (field reading distance).
export function EmptyBlock({ title, body }: { title: string; body?: string }) {
  return (
    <EmptyState
      title={title}
      description={body ? <span className="text-lg leading-snug">{body}</span> : undefined}
    />
  )
}

/** Ek screen ka ek bada primary kaam. */
export function PrimaryButton({
  children, onClick, disabled, loading, className,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  /** Kaam chal raha hai: spinner + aria-busy + disabled (shabd caller badalta hai). */
  loading?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'sw-press flex min-h-14 w-full scroll-mb-24 items-center justify-center gap-2 rounded-full bg-sw-forest px-6 text-xl font-bold text-sw-lime shadow-lift outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 disabled:opacity-50 sm:w-auto sm:min-w-64',
        className,
      )}
    >
      {loading ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" aria-hidden /> : null}
      {children}
    </button>
  )
}

export function SecondaryButton({
  children, onClick, disabled, className,
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'sw-press inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 text-lg font-semibold text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-50',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** Bade haan/na button — checklist ka dil. */
export function YesNo({
  value, onChange, label,
}: {
  value: boolean | null
  onChange: (v: boolean) => void
  label: string
}) {
  const t = useT()
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      <button
        type="button"
        aria-pressed={value === true}
        onClick={() => onChange(true)}
        className={cn(
          'sw-press flex min-h-14 items-center justify-center gap-2 rounded-card text-xl font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60',
          value === true
            ? 'bg-destructive text-destructive-foreground shadow-lift'
            : 'border border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage',
        )}
      >
        <Check className="h-6 w-6" aria-hidden />
        {t('common.yes')}
      </button>
      <button
        type="button"
        aria-pressed={value === false}
        onClick={() => onChange(false)}
        className={cn(
          'sw-press flex min-h-14 items-center justify-center gap-2 rounded-card text-xl font-bold outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60',
          value === false
            ? 'bg-sw-forest text-sw-lime shadow-lift'
            : 'border border-sw-hairline bg-sw-card text-sw-ink hover:bg-sw-sage',
        )}
      >
        <X className="h-6 w-6" aria-hidden />
        {t('common.no')}
      </button>
    </div>
  )
}

export function NumberField({
  label, value, onChange, inputMode = 'numeric', step, enterKeyHint = 'next',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  inputMode?: 'numeric' | 'decimal'
  step?: string
  enterKeyHint?: 'next' | 'done' | 'go' | 'search' | 'send'
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-lg font-semibold text-sw-ink">{label}</span>
      <input
        type="number"
        inputMode={inputMode}
        step={step}
        value={value}
        enterKeyHint={enterKeyHint}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-14 w-full scroll-mb-32 rounded-card border border-input bg-sw-card px-4 text-2xl font-bold text-sw-ink outline-none focus:border-sw-olive focus:ring-[3px] focus:ring-sw-olive/40"
      />
    </label>
  )
}

export function TextField({
  label, value, onChange, type = 'text', placeholder, autoComplete, enterKeyHint = 'next',
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  placeholder?: string
  autoComplete?: string
  enterKeyHint?: 'next' | 'done' | 'go' | 'search' | 'send'
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-lg font-semibold text-sw-ink">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        enterKeyHint={type === 'date' ? undefined : enterKeyHint}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-14 w-full scroll-mb-32 rounded-card border border-input bg-sw-card px-4 text-xl text-sw-ink outline-none placeholder:text-sw-muted focus:border-sw-olive focus:ring-[3px] focus:ring-sw-olive/40"
      />
    </label>
  )
}

/** Doctor ka faisla aakhri + clinical validation pending (imaandaar note). */
export function ClinicalNote() {
  const t = useT()
  return (
    <div className="rounded-card border border-sw-hairline bg-sw-sage px-4 py-3 dark:bg-sw-card">
      <p className="text-lg font-bold leading-snug text-sw-ink">{t('asha.danger.doctorFinal')}</p>
      <p className="mt-1 text-base leading-snug text-sw-muted">{t('asha.danger.clinicalNote')}</p>
    </div>
  )
}

export function formatDate(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'as' ? 'as-IN' : 'en-IN'
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

export function formatDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'as' ? 'as-IN' : 'en-IN'
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(d)
}


/* ---- Shared panel-deficiency helpers (2026-12-25 audit) -------------
   Synchronous in-flight guard: busy state alone lets a fast
   double-tap fire a mutation twice before React re-renders the
   disabled button. Same contract as patient/kit.tsx. */
export function createInFlightGuard() {
  const active = new Set<string>()
  const order: string[] = []
  return {
    tryStart(key = 'default'): boolean {
      if (active.has(key)) return false
      active.add(key)
      order.push(key)
      return true
    },
    end(key?: string): void {
      const k = key ?? order[order.length - 1]
      if (k === undefined) return
      active.delete(k)
      const i = order.lastIndexOf(k)
      if (i >= 0) order.splice(i, 1)
    },
    isActive(key = 'default'): boolean {
      return active.has(key)
    },
  }
}

export type InFlightGuard = ReturnType<typeof createInFlightGuard>

export function useInFlightGuard(): InFlightGuard {
  const [guard] = React.useState(createInFlightGuard)
  return guard
}

/** Array or empty array — partial API payloads never crash a .map. */
export function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : []
}

/** Visible-count cap with honest count + load-more (no silent caps). */
export function useVisibleCount(step = 12, resetKey: unknown = '') {
  const [count, setCount] = React.useState(step)
  const [seenKey, setSeenKey] = React.useState(resetKey)
  if (seenKey !== resetKey) {
    setSeenKey(resetKey)
    setCount(step)
  }
  return {
    count,
    showMore: () => setCount((c) => c + step),
  }
}

export function ShowMore({
  shown, total, onMore, label, countLabel,
}: {
  shown: number
  total: number
  onMore: () => void
  label: string
  countLabel: string
}) {
  if (total <= 0) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <p className="text-base text-sw-muted">{countLabel}</p>
      {shown < total ? (
        <SecondaryButton onClick={onMore}>{label}</SecondaryButton>
      ) : null}
    </div>
  )
}

/** i18n with English fallback so a missing key never renders raw. */
export function tOr(
  t: (key: string, vars?: Record<string, string | number>) => string,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
): string {
  const v = t(key, vars)
  return v === key ? fallback : v
}
