'use client'
// Real public directory (audit Part 1 #5/#8/#9): the public pages used
// to be brochures only — no doctor/pharmacy/lab list, no medicine
// search before login. These lists read the already-public APIs
// (/api/v1/doctors|pharmacies|labs|medicines, approved-only server
// side) and show honest loading / empty / error states. Booking and
// ordering still need login, and the CTA says so.
import * as React from 'react'
import Link from 'next/link'
import { Search, X } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { DirectoryShell, DirectorySkeletonRows } from './directory-shell'

export type DirectoryKind = 'medicines' | 'doctors' | 'pharmacies' | 'labs'

interface Row {
  id: string
  title: string
  sub: string
  meta?: string
}

const ENDPOINT: Record<DirectoryKind, string> = {
  medicines: '/api/v1/medicines?limit=50',
  doctors: '/api/v1/doctors',
  pharmacies: '/api/v1/pharmacies',
  labs: '/api/v1/labs',
}

const APP_HREF: Record<DirectoryKind, string> = {
  medicines: '/app/medicines',
  doctors: '/app/doctors',
  pharmacies: '/app/pharmacies',
  labs: '/app/labs',
}

function toRow(kind: DirectoryKind, raw: Record<string, unknown>): Row | null {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '')
  const rating = typeof raw.rating === 'number' && raw.rating > 0 ? raw.rating : null
  const ratingCount = typeof raw.ratingCount === 'number' ? raw.ratingCount : null
  // A rating without its review count is not shown (no fake trust).
  const ratingText = rating !== null && ratingCount !== null && ratingCount > 0
    ? `★ ${rating.toFixed(1)} (${ratingCount})`
    : ''
  if (kind === 'medicines') {
    const title = [s(raw.name), s(raw.strength), s(raw.form)].filter(Boolean).join(' ')
    if (!title) return null
    return {
      id: String(raw.id),
      title,
      sub: [s(raw.genericName), s(raw.composition), s(raw.manufacturer)].filter(Boolean).join(' · '),
      meta: raw.prescriptionRequired ? 'Rx' : undefined,
    }
  }
  if (kind === 'doctors') {
    const user = (raw.user ?? {}) as Record<string, unknown>
    const title = s(user.name) || s(raw.name)
    if (!title) return null
    const fee = typeof raw.consultationFee === 'number' && raw.consultationFee > 0
      ? `₹${raw.consultationFee}`
      : ''
    return {
      id: String(raw.id),
      title,
      sub: [s(raw.specialty), s(raw.qualification)].filter(Boolean).join(' · '),
      meta: [ratingText, fee].filter(Boolean).join(' · ') || undefined,
    }
  }
  const title = s(raw.name)
  if (!title) return null
  const distance = typeof raw.distanceKm === 'number' ? `${raw.distanceKm.toFixed(1)} km` : ''
  return {
    id: String(raw.id),
    title,
    sub: [s(raw.city), s(raw.address), s(raw.pincode)].filter(Boolean).join(' · '),
    meta: [ratingText, distance, s(raw.operatingHours)].filter(Boolean).join(' · ') || undefined,
  }
}

export function PublicDirectory({ kind, heading }: { kind: DirectoryKind; heading: string }) {
  const t = useT()
  const [rows, setRows] = React.useState<Row[] | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [reloadKey, setReloadKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    setFailed(false)
    setRows(null)
    // Bounded fetch (fix round 4, tightened round 6): the 2.5s timer
    // settles the UI itself — aborting the fetch AND showing the
    // honest error + retry — so a hanging API (or a body read that
    // ignores the abort signal) can never leave skeleton bars past
    // ~2.5s. Warm listings still took ~3–5s to resolve in re-audit
    // 5 (local API 500 path); re-measure the bound in prod, where a
    // healthy API should answer well inside it.
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      controller.abort()
      if (!cancelled) setFailed(true)
    }, 2500)
    fetch(ENDPOINT[kind], { headers: { accept: 'application/json' }, signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const data = (await res.json()) as { items?: unknown }
        const items = Array.isArray(data.items) ? data.items : []
        if (!cancelled) {
          setRows(
            items
              .map((item) => toRow(kind, item as Record<string, unknown>))
              .filter((row): row is Row => row !== null),
          )
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
      .finally(() => window.clearTimeout(timer))
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [kind, reloadKey])

  const inputRef = React.useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()
  const visible = rows === null ? null : q
    ? rows.filter((r) => `${r.title} ${r.sub}`.toLowerCase().includes(q))
    : rows

  return (
    <DirectoryShell
      heading={heading}
      note={kind === 'medicines' ? t('pub.dir.medNote') : undefined}
      ctaHref={APP_HREF[kind]}
      ctaLabel={t('pub.nav.openApp')}
      loginNote={t('pub.loginNeeded')}
      search={
        <div className="mt-6 flex min-h-14 max-w-xl items-center gap-2 rounded-[14px] border border-input bg-sw-card py-1 pe-1.5 ps-5 transition focus-within:border-sw-olive focus-within:ring-[3px] focus-within:ring-sw-olive/40">
          <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
          <label className="sr-only" htmlFor={`dir-search-${kind}`}>{t('common.search')}</label>
          <input
            id={`dir-search-${kind}`}
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('common.search')}
            list={rows && rows.length > 0 ? `dir-suggest-${kind}` : undefined}
            autoComplete="off"
            className="h-11 min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label={t('v6.doc.common.clearSearch')}
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          ) : null}
        </div>
      }
    >
      {rows && rows.length > 0 ? (
        <datalist id={`dir-suggest-${kind}`}>
          {[...new Set(rows.map((r) => r.title))].slice(0, 30).map((title) => (
            <option key={title} value={title} />
          ))}
        </datalist>
      ) : null}

      {failed ? (
        <div role="alert" className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 text-base text-sw-ink">
          <p>{t('pub.dir.error')}</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="pressable mt-4 inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
          >
            {t('common.retry')}
          </button>
        </div>
      ) : visible === null ? (
        <DirectorySkeletonRows label={t('common.loading')} />
      ) : visible.length === 0 ? (
        <div className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed text-sw-muted">
          <p>{q && rows && rows.length > 0 && kind === 'medicines' ? t('med.noResults') : t('pub.dir.empty')}</p>
          <p className="mt-4 flex flex-wrap items-center gap-3">
            {q ? (
              <button
                type="button"
                onClick={() => { setQuery(''); inputRef.current?.focus() }}
                className="pressable inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-5 font-bold text-sw-forest outline-none transition hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                {t('v6.doc.common.clearSearch')}
              </button>
            ) : null}
            <Link
              href={kind === 'medicines' ? '/app/requests/new' : `/partner-apply?role=${kind === 'pharmacies' ? 'PHARMACY' : kind === 'doctors' ? 'DOCTOR' : 'LAB'}`}
              prefetch={false}
              className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
            >
              {kind === 'medicines' ? t('pub.med.cta2') : t('pub2.partner.cta')}
            </Link>
            {kind === 'medicines' ? <span>{t('pub.loginNeeded')}</span> : null}
          </p>
        </div>
      ) : (
        <ul className="mt-6 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
          {visible.slice(0, 30).map((row, i) => (
            <li key={row.id} className={`px-5 py-4 sm:px-6 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="min-w-0 break-words text-base font-bold text-sw-ink">{row.title}</span>
                {row.meta ? <span className="shrink-0 text-sm font-semibold text-sw-olive">{row.meta}</span> : null}
              </p>
              {row.sub ? <p className="mt-1 break-words text-sm leading-relaxed text-sw-muted">{row.sub}</p> : null}
            </li>
          ))}
        </ul>
      )}

    </DirectoryShell>
  )
}
