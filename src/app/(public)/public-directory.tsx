'use client'
// Real public directory (audit Part 1 #5/#8/#9): the public pages used
// to be brochures only — no doctor/pharmacy/lab list, no medicine
// search before login. These lists read the already-public APIs
// (/api/v1/doctors|pharmacies|labs|medicines, approved-only server
// side) and show honest loading / empty / error states. Booking and
// ordering still need login, and the CTA says so.
//
// Report §3.2–3.4 fixes: every row is a real link (medicine → public
// detail page; doctor/lab/pharmacy → login with a validated ?next=
// back to the exact booking/list screen, honoured by setSession);
// the fetch bound is ~10s for slow rural networks with a visible
// slow-connection state after 3s (was 2.5s → error for real users);
// the count is honest ("showing X of Y loaded", load-more in batches)
// instead of a silent 30-row truncation.
import * as React from 'react'
import Link from 'next/link'
import { ChevronRight, Search, Star, X } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { DirectoryShell, DirectorySkeletonRows } from './directory-shell'

export type DirectoryKind = 'medicines' | 'doctors' | 'pharmacies' | 'labs'

interface Row {
  id: string
  title: string
  sub: string
  meta?: string
  rating?: string
  href: string
}

const PAGE_SIZE = 30
/** Server caps: medicines honours ?limit (max 200); the other lists
 *  take 200 server-side. Hitting the cap means more may exist — the
 *  UI says so instead of implying the loaded set is everything. */
const FETCH_LIMIT: Record<DirectoryKind, number> = {
  medicines: 50,
  doctors: 200,
  pharmacies: 200,
  labs: 200,
}

const ENDPOINT: Record<DirectoryKind, string> = {
  medicines: `/api/v1/medicines?limit=${FETCH_LIMIT.medicines}`,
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

/** Login wall with return path: setSession validates ?next= against
 *  the role (safeNextPath) and lands the user back here after login. */
const loginNext = (path: string) => `/login?next=${encodeURIComponent(path)}`

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
}

function toRow(kind: DirectoryKind, raw: Record<string, unknown>): Row | null {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '')
  const id = String(raw.id ?? '')
  if (!id) return null
  const rating = typeof raw.rating === 'number' && raw.rating > 0 ? raw.rating : null
  const ratingCount = typeof raw.ratingCount === 'number' ? raw.ratingCount : null
  // A rating without its review count is not shown (no fake trust).
  const ratingText = rating !== null && ratingCount !== null && ratingCount > 0
    ? `${rating.toFixed(1)} (${ratingCount})`
    : undefined
  if (kind === 'medicines') {
    const title = [s(raw.name), s(raw.strength), s(raw.form)].filter(Boolean).join(' ')
    if (!title) return null
    // Same public slug shape as lib/generic-substitutes medicineSlug
    // ("<name>-<strength>-<form>--<id>"), inlined so the client bundle
    // does not pull the substitutes module for one string.
    const base = [s(raw.name), s(raw.strength), s(raw.form)].map(slugify).filter(Boolean).join('-') || 'medicine'
    return {
      id,
      title,
      sub: [s(raw.genericName), s(raw.composition), s(raw.manufacturer)].filter(Boolean).join(' · '),
      meta: raw.prescriptionRequired ? 'Rx' : undefined,
      href: `/medicines/${base}--${id}`,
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
      id,
      title,
      sub: [s(raw.specialty), s(raw.qualification)].filter(Boolean).join(' · '),
      meta: fee || undefined,
      rating: ratingText,
      href: loginNext(`/app/appointments/book?doctorId=${encodeURIComponent(id)}`),
    }
  }
  const title = s(raw.name)
  if (!title) return null
  const distance = typeof raw.distanceKm === 'number' ? `${raw.distanceKm.toFixed(1)} km` : ''
  return {
    id,
    title,
    sub: [s(raw.city), s(raw.address), s(raw.pincode)].filter(Boolean).join(' · '),
    meta: [distance, s(raw.operatingHours)].filter(Boolean).join(' · ') || undefined,
    rating: ratingText,
    href: kind === 'labs'
      ? loginNext(`/app/labs/book?labId=${encodeURIComponent(id)}`)
      : loginNext('/app/pharmacies'),
  }
}

export function PublicDirectory({ kind, heading }: { kind: DirectoryKind; heading: string }) {
  const t = useT()
  // New strings pending i18n packs (out of this change's scope):
  // English fallback, never a raw key. Keys: pub.dir.slow,
  // pub.dir.showing, pub.dir.loadMore, pub.dir.moreMayExist.
  const tx = (key: string, fallback: string, vars?: Record<string, string | number>) => {
    const v = t(key, vars)
    return v === key ? fallback : v
  }
  const [rows, setRows] = React.useState<Row[] | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [slow, setSlow] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [shown, setShown] = React.useState(PAGE_SIZE)
  const [reloadKey, setReloadKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    setFailed(false)
    setSlow(false)
    setRows(null)
    setShown(PAGE_SIZE)
    // ~10s bound (report §3.3): rural connections routinely need
    // longer than the old 2.5s, which turned the primary content
    // into an error. After 3s the skeleton says the connection is
    // slow and to keep waiting; only at 10s do we abort + offer
    // retry. The timer settles the UI itself so a body read that
    // ignores the abort signal cannot hang the skeleton forever.
    const controller = new AbortController()
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setSlow(true)
    }, 3000)
    const timer = window.setTimeout(() => {
      controller.abort()
      if (!cancelled) setFailed(true)
    }, 10000)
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
      .finally(() => {
        window.clearTimeout(timer)
        window.clearTimeout(slowTimer)
      })
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      window.clearTimeout(slowTimer)
      controller.abort()
    }
  }, [kind, reloadKey])

  const inputRef = React.useRef<HTMLInputElement>(null)
  const q = query.trim().toLowerCase()
  const visible = rows === null ? null : q
    ? rows.filter((r) => `${r.title} ${r.sub}`.toLowerCase().includes(q))
    : rows
  const capped = rows !== null && rows.length >= FETCH_LIMIT[kind]

  return (
    <DirectoryShell
      heading={heading}
      note={kind === 'medicines' ? t('pub.dir.medNote') : undefined}
      ctaHref={APP_HREF[kind]}
      ctaLabel={t('pub.nav.openApp')}
      loginNote={t('pub.loginNeeded')}
      search={
        <div className="mt-6 flex min-h-14 max-w-xl items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card py-1 pe-1.5 ps-5 transition focus-within:border-sw-olive focus-within:ring-[3px] focus-within:ring-sw-olive/40">
          <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
          <label className="sr-only" htmlFor={`dir-search-${kind}`}>{t('common.search')}</label>
          <input
            id={`dir-search-${kind}`}
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShown(PAGE_SIZE) }}
            placeholder={kind === 'medicines' ? t('common.search.placeholder') : t('common.search')}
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
        <>
          <DirectorySkeletonRows label={t('common.loading')} />
          {slow ? (
            <p role="status" className="mt-3 text-base font-semibold leading-relaxed text-sw-muted">
              {tx('pub.dir.slow', 'Your connection is slow — this list is still loading. Please wait a little.')}
            </p>
          ) : null}
        </>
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
        <>
          {/* Honest count (report §3.4): never imply the loaded set
              is the whole network/catalogue when a cap was hit. */}
          <p role="status" className="mt-5 text-base font-semibold text-sw-muted">
            {tx('pub.dir.showing', `Showing ${Math.min(shown, visible.length)} of ${visible.length}`, {
              shown: Math.min(shown, visible.length),
              total: visible.length,
            })}
            {capped && !q
              ? ` · ${tx('pub.dir.moreMayExist', 'More may be available — search to narrow the list.')}`
              : ''}
          </p>
          <ul className="mt-3 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
            {visible.slice(0, shown).map((row, i) => (
              <li key={row.id} className={i > 0 ? 'border-t border-sw-hairline' : ''}>
                <Link
                  href={row.href}
                  prefetch={false}
                  className="pressable flex min-h-14 items-center gap-3 px-5 py-4 outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 dark:hover:bg-white/10 sm:px-6"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <span className="min-w-0 break-words text-base font-bold text-sw-ink">{row.title}</span>
                      {row.rating || row.meta ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-sw-olive">
                          {row.rating ? (
                            <>
                              <Star className="h-4 w-4 fill-sw-olive text-sw-olive" aria-hidden />
                              {row.rating}
                            </>
                          ) : null}
                          {row.rating && row.meta ? <span aria-hidden>·</span> : null}
                          {row.meta}
                        </span>
                      ) : null}
                    </span>
                    {row.sub ? <span className="mt-1 block break-words text-sm leading-relaxed text-sw-muted">{row.sub}</span> : null}
                    {kind !== 'medicines' ? (
                      <span className="mt-1 block text-sm font-semibold text-sw-muted">{t('pub.loginNeeded')}</span>
                    ) : null}
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-sw-olive rtl:-scale-x-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          {visible.length > shown ? (
            <p className="mt-4">
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE_SIZE)}
                className="pressable inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-5 font-bold text-sw-forest outline-none transition hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                {tx('pub.dir.loadMore', 'Show more')}
              </button>
            </p>
          ) : null}
        </>
      )}

    </DirectoryShell>
  )
}
