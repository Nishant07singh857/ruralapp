'use client'
// Medicine catalogue bodies via i18n (English default, toggle changes
// all). Disclaimer uses med.substitutes.disclaimer — a human-review
// key: beta languages keep the Hindi text by design (lib/i18n.ts).
// v6: editorial hero band, RichRow medicine ledger, MRP StatHero
// (real catalogue data only), facts ledger, substitute cards with
// savings chips + polished table, EmptyArt states. Data logic and
// every disclaimer/schedule rule unchanged.
import * as React from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowRight, Pill, Search, ShieldCheck, X } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { EmptyArt } from '@/components/design/empty-art'
import { RichRow } from '@/components/design/rich-row'
import { StatHero } from '@/components/design/stat-hero'
import { formatINR } from '@/lib/money'
import type { PublicMedicine, SubstitutesResult } from '@/lib/generic-substitutes'

const BADGE = 'flex items-center gap-2 text-sm font-bold text-sw-olive'
const panelStyle: React.CSSProperties = {
  backgroundColor: 'var(--sw-forest)',
  backgroundImage: 'linear-gradient(160deg, #0d443c 0%, var(--sw-forest) 55%, var(--sw-forest-deep) 100%)',
}

function Disclaimer({ text }: { text: string }) {
  return (
    <div className="mt-6 flex items-start gap-3.5 rounded-card border border-sw-olive/30 bg-sw-mint p-5 text-base leading-relaxed text-sw-forest sm:p-6">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest">
        <AlertTriangle className="h-5 w-5" aria-hidden />
      </span>
      <p className="min-w-0 pt-2">{text}</p>
    </div>
  )
}

export function CatalogueIndexSection({
  medicines,
  initialQuery = '',
  loadFailed = false,
}: {
  medicines: PublicMedicine[]
  /** Server-searched ?q= (whole catalogue) — see medicines/all. */
  initialQuery?: string
  /** Catalogue fetch failed/timed out server-side: honest error +
   *  retry instead of the generic error boundary (re-audit). */
  loadFailed?: boolean
}) {
  const t = useT()
  const [query, setQuery] = React.useState(initialQuery)
  const inputRef = React.useRef<HTMLInputElement>(null)
  // Typing narrows the fetched set instantly; submitting re-searches
  // the whole catalogue server-side (scope note under the box says
  // so — the fetched set alone is not the whole catalogue).
  const needle = query.trim().toLowerCase()
  const visible = needle && needle !== initialQuery.trim().toLowerCase()
    ? medicines.filter((m) =>
        [m.name, m.genericName, m.composition, m.manufacturer, m.strength]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      )
    : medicines
  return (
    <section className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8">
      <div className="grid items-end gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="min-w-0">
          <p className={BADGE}><Pill className="h-5 w-5" aria-hidden /> {t('pub.cat.badge')}</p>
          <h1 className="sw-home-title mt-5 text-4xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-5xl">{t('pub.cat.all')}</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-sw-muted">{t('pub.cat.sub')}</p>
          {loadFailed ? null : (
            <p className="mt-3">
              <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">{t('pub.cat.searchPage')}</Link>
            </p>
          )}
        </div>
        {medicines.length > 0 ? (
          <StatHero tone="mint" label={t('pub.cat.badge')} value={String(medicines.length)} sub={t('pub6.cat.shown')} />
        ) : null}
      </div>
      {/* Disclaimer sits ONCE, after the list (below). The sub now
          only says what a medicine page shows and the search-scope
          line only how search behaves — the catalogue-limit warning
          lives in the single disclaimer, not repeated three times
          up the page (re-audit 7). */}
      <form action="/medicines/all" method="get" role="search" className="mt-8 flex max-w-xl items-center gap-2">
        <div className="flex min-h-14 min-w-0 flex-1 items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card py-1 pe-1.5 ps-5 transition focus-within:border-sw-olive focus-within:ring-[3px] focus-within:ring-sw-olive/40">
          <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
          <label className="sr-only" htmlFor="catalogue-search">{t('common.search')}</label>
          <input
            id="catalogue-search"
            ref={inputRef}
            type="search"
            name="q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('common.search')}
            list={medicines.length > 0 ? 'catalogue-suggest' : undefined}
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
        {medicines.length > 0 ? (
          <datalist id="catalogue-suggest">
            {[...new Set(medicines.map((m) => m.name))].slice(0, 30).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        ) : null}
        <button
          type="submit"
          className="pressable inline-flex min-h-14 shrink-0 items-center rounded-full bg-sw-forest px-5 text-base font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 dark:bg-sw-lime dark:text-sw-forest"
        >
          {t('common.search')}
        </button>
      </form>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-sw-muted">{t('pub.cat.searchScope')}</p>
      {medicines.length > 0 ? (
        <p role="status" className="mt-2 max-w-xl text-base font-semibold text-sw-muted">
          {(() => {
            const v = t('pub.dir.showing', { shown: visible.length, total: medicines.length })
            return v === 'pub.dir.showing' ? `Showing ${visible.length} of ${medicines.length}` : v
          })()}
          {medicines.length >= 200 ? ` · ${(() => { const v = t('pub.dir.moreMayExist'); return v === 'pub.dir.moreMayExist' ? 'More may be available — search to narrow the list.' : v })()}` : ''}
        </p>
      ) : null}
      {initialQuery ? (
        <p className="mt-2">
          <Link prefetch={false} href="/medicines/all" className="pressable inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.cat.all')}
          </Link>
        </p>
      ) : null}
      {loadFailed ? (
        <div role="alert" className="mt-8 rounded-sheet border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed text-sw-ink sm:p-8">
          <p>{t('pub.dir.error')}</p>
          <p className="mt-4 flex flex-wrap items-center gap-3">
            <Link prefetch={false} href={initialQuery ? `/medicines/all?q=${encodeURIComponent(initialQuery)}` : '/medicines/all'} className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
              {t('common.retry')}
            </Link>
            <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-5 font-bold text-sw-forest outline-none transition hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              {t('pub.cat.searchPage')}
            </Link>
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-8 rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <EmptyArt kind="pill" title={medicines.length === 0 ? t('pub.cat.empty') : t('pub.dir.empty')} />
          <p className="mt-4 flex flex-wrap items-center gap-3 text-base text-sw-muted">
            <Link prefetch={false} href="/app/requests/new" className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
              {t('pub.med.cta2')}
            </Link>
            <span>{t('pub.loginNeeded')}</span>
          </p>
        </div>
      ) : (
        <ul className="mt-8 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
          {visible.map((med, i) => {
            const rx = med.prescriptionRequired || med.scheduleClass !== 'OTC'
            return (
              <li key={med.id} className={i > 0 ? 'border-t border-sw-hairline' : ''}>
                <Link
                  prefetch={false}
                  href={`/medicines/${med.slug}`}
                  className="block outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
                >
                  <RichRow
                    icon={<Pill className="h-6 w-6" aria-hidden />}
                    title={[med.name, med.strength, med.form].filter(Boolean).join(' ')}
                    sub={med.composition ?? undefined}
                    status={rx ? t('pub.cat.rxRequired') : undefined}
                    statusTone="warn"
                    chevron
                  />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {/* One disclaimer block: live-stock limit + catalogue-only
          warning together, stated once (re-audit 7). */}
      <Disclaimer text={`${t('pub2.hero.searchNote')} ${t('med.substitutes.disclaimer')}`} />
    </section>
  )
}

export function CatalogueMedicineSection({ result }: { result: SubstitutesResult }) {
  const t = useT()
  const pub = result.source
  const title = [pub.name, pub.strength, pub.form].filter(Boolean).join(' ')
  const facts: Array<[string, string]> = [
    ...(pub.genericName ? [[t('pub.cat.generic'), pub.genericName] as [string, string]] : []),
    ...(pub.composition ? [[t('pub.cat.composition'), pub.composition] as [string, string]] : []),
    ...(pub.strength ? [[t('pub.cat.strength'), pub.strength] as [string, string]] : []),
    ...(pub.form ? [[t('pub.cat.form'), pub.form] as [string, string]] : []),
    ...(pub.manufacturer ? [[t('pub.cat.manufacturer'), pub.manufacturer] as [string, string]] : []),
    ...(pub.packSize ? [[t('pub.cat.pack'), pub.packSize] as [string, string]] : []),
    ...(pub.category ? [[t('pub.cat.category'), pub.category] as [string, string]] : []),
  ]
  const diffText = (option: SubstitutesResult['substitutes'][number]) =>
    option.priceComparison === 'COMPARABLE' && option.savingsPaise !== null && option.savingsPercent !== null
      ? option.savingsPaise > 0
        ? t('pub.cat.less', { amount: formatINR(option.savingsPaise), percent: option.savingsPercent })
        : option.savingsPaise < 0
          ? t('pub.cat.more', { amount: formatINR(-option.savingsPaise) })
          : t('pub.cat.sameMrp')
      : option.priceComparison === 'DIFFERENT_PACK_SIZE' ? t('pub.cat.diffPack') : '—'
  const diffTone = (option: SubstitutesResult['substitutes'][number]) =>
    option.priceComparison === 'COMPARABLE' && option.savingsPaise !== null && option.savingsPaise > 0
      ? 'bg-sw-mint text-sw-forest'
      : 'bg-sw-sage text-sw-muted'
  const schedule = pub.scheduleClass === 'X' ? t('pub.cat.schedX')
    : pub.scheduleClass === 'H1' ? t('pub.cat.schedH1')
    : pub.scheduleClass === 'H' || pub.prescriptionRequired ? t('pub.cat.schedH')
    : t('pub.cat.schedNone')
  const rx = pub.prescriptionRequired || pub.scheduleClass !== 'OTC'
  return (
    <section className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-6 sm:py-16 lg:px-8">
      <nav aria-label={t('pub.cat.breadcrumb')} className="flex flex-wrap items-center gap-2 text-base text-sw-muted">
        <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 font-semibold">{t('pub.med.badge')}</Link>
        {' / '}
        <Link prefetch={false} href="/medicines/all" className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 font-semibold">{t('pub.cat.all')}</Link>
        {' / '}
        <span aria-current="page" className="min-w-0 break-words font-semibold text-sw-ink">{pub.name}</span>
      </nav>

      {/* Medicine hero band */}
      <div className="relative mt-4 overflow-hidden rounded-sheet p-6 text-white shadow-[0_32px_64px_-40px_rgba(7,42,38,0.8)] sm:p-8" style={panelStyle}>
        <div className="relative grid items-end gap-6 lg:grid-cols-[1.6fr_1fr]">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-sw-lime px-4 py-2 text-sm font-bold text-sw-forest">
              <Pill className="h-4 w-4" aria-hidden /> {t('pub.cat.info')}
            </p>
            <h1 className="sw-home-title mt-5 break-words text-4xl font-semibold leading-[1.1] tracking-[-0.015em] sm:text-5xl">{title}</h1>
            {pub.genericName ? <p className="mt-3 text-base text-sw-cream/85">{t('pubv2.generic')}: <span className="font-semibold text-white">{pub.genericName}</span></p> : null}
            {rx ? (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/35 px-4 py-2 text-sm font-bold text-sw-cream">
                <ShieldCheck className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden /> {t('pub.cat.rxRequired')}
              </p>
            ) : null}
          </div>
          {pub.mrpPaise !== null ? (
            <StatHero tone="mint" label={t('pub.cat.mrp')} value={formatINR(pub.mrpPaise)} sub={pub.packSize ?? undefined} />
          ) : null}
        </div>
      </div>

      <Disclaimer text={t('med.substitutes.disclaimer')} />

      <dl className="mt-8 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
        {facts.map(([label, value], i) => (
          <div key={label} className={`grid grid-cols-1 gap-0.5 px-5 py-4 text-base sm:grid-cols-[12rem_1fr] sm:gap-4 sm:px-6 ${i > 0 ? 'border-t border-sw-hairline' : ''}`}>
            <dt className="text-sm font-bold uppercase tracking-[0.1em] text-sw-olive sm:pt-0.5">{label}</dt>
            <dd className="min-w-0 break-words font-medium text-sw-ink">{value}</dd>
          </div>
        ))}
        <div className="grid grid-cols-1 gap-0.5 border-t border-sw-hairline bg-sw-sage/70 px-5 dark:bg-white/10 py-4 text-base sm:grid-cols-[12rem_1fr] sm:gap-4 sm:px-6">
          <dt className="text-sm font-bold uppercase tracking-[0.1em] text-sw-olive sm:pt-0.5">{t('pub.cat.rxRule')}</dt>
          <dd className="min-w-0 font-medium text-sw-ink">{schedule}</dd>
        </div>
      </dl>
      <p className="mt-3 text-sm leading-relaxed text-sw-muted">{t('pub.cat.noUses')}</p>

      <h2 className="mt-14 text-3xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-4xl">{t('pub.cat.sameTitle')}</h2>
      {result.scheduleXBlocked ? (
        <div className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <EmptyArt kind="shield" title={t('pub.cat.schedXBlocked')} />
        </div>
      ) : result.insufficientCatalogueData ? (
        <div className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <EmptyArt kind="doc" title={t('pub.cat.insufficient')} />
        </div>
      ) : result.substitutes.length === 0 ? (
        <div className="mt-6 rounded-sheet border border-sw-hairline bg-sw-card p-6 sm:p-8">
          <EmptyArt kind="search" title={t('pub.cat.none')} />
        </div>
      ) : (
        <>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-sw-muted">
            {t('pub.cat.sameNote', { rx: pub.prescriptionRequired || pub.scheduleClass !== 'OTC' ? t('pub.cat.sameNoteRx') : '' })}
          </p>
          <ul className="mt-6 space-y-3 sm:hidden">
            {result.substitutes.map((option) => (
              <li key={option.medicine.id} className="rounded-card border border-sw-hairline bg-sw-card p-5 text-base">
                <div className="flex items-start justify-between gap-3">
                  <Link prefetch={false} href={`/medicines/${option.medicine.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 min-w-0 break-words">
                    {option.medicine.name}
                  </Link>
                  <span className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${diffTone(option)}`}>{diffText(option)}</span>
                </div>
                {option.requiresPharmacistConfirmation ? (
                  <span className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-sw-olive">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> {t('med.substitutes.rxPharmacist')}
                  </span>
                ) : null}
                <dl className="mt-3 space-y-1.5 border-t border-sw-hairline pt-3">
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">{t('pub.cat.manufacturer')}</dt><dd className="min-w-0 break-words text-right font-medium">{option.medicine.manufacturer ?? '—'}</dd></div>
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">{t('pub.cat.pack')}</dt><dd className="min-w-0 break-words text-right font-medium">{option.medicine.packSize ?? '—'}</dd></div>
                  <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-sw-muted">MRP</dt><dd className="font-bold tabular-nums text-sw-forest">{option.medicine.mrpPaise !== null ? formatINR(option.medicine.mrpPaise) : t('med.substitutes.priceUnknown')}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="mt-6 hidden overflow-x-auto rounded-sheet border border-sw-hairline bg-sw-card sm:block">
            <table className="w-full min-w-[36rem] text-left text-base">
              <thead className="bg-sw-forest text-white">
                <tr>
                  <th className="px-5 py-3.5 font-bold">{t('pub.cat.colMedicine')}</th>
                  <th className="px-5 py-3.5 font-bold">{t('pub.cat.manufacturer')}</th>
                  <th className="px-5 py-3.5 font-bold">{t('pub.cat.pack')}</th>
                  <th className="px-5 py-3.5 font-bold">MRP</th>
                  <th className="px-5 py-3.5 font-bold">{t('pub.cat.colDiff')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sw-hairline">
                {result.substitutes.map((option, i) => (
                  <tr key={option.medicine.id} className={i % 2 === 1 ? 'bg-sw-sage/50 dark:bg-white/5' : ''}>
                    <td className="px-5 py-3">
                      <Link prefetch={false} href={`/medicines/${option.medicine.slug}`} className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-card px-4 font-bold text-sw-forest outline-none transition-colors hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
                        {option.medicine.name}
                      </Link>
                      {option.requiresPharmacistConfirmation ? (
                        <span className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-sw-olive">
                          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden /> {t('med.substitutes.rxPharmacist')}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3">{option.medicine.manufacturer ?? '—'}</td>
                    <td className="px-5 py-3">{option.medicine.packSize ?? '—'}</td>
                    <td className="px-5 py-3 font-bold tabular-nums text-sw-forest">{option.medicine.mrpPaise !== null ? formatINR(option.medicine.mrpPaise) : t('med.substitutes.priceUnknown')}</td>
                    <td className="px-5 py-3">
                      <span className={`inline-block rounded-full px-3 py-1.5 text-sm font-bold ${diffTone(option)}`}>{diffText(option)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {result.relatedNotEquivalent.length > 0 ? (
        <>
          <h2 className="mt-14 text-2xl font-semibold leading-[1.1] tracking-[-0.015em] text-sw-forest sm:text-3xl">{t('pub.cat.relatedTitle')}</h2>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-sw-muted">{t('pub.cat.relatedNote')}</p>
          <ul className="mt-5 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
            {result.relatedNotEquivalent.map((related, i) => (
              <li key={related.medicine.id} className={i > 0 ? 'border-t border-sw-hairline' : ''}>
                <Link
                  prefetch={false}
                  href={`/medicines/${related.medicine.slug}`}
                  className="block outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50"
                >
                  <RichRow
                    icon={<Pill className="h-6 w-6" aria-hidden />}
                    title={[related.medicine.name, related.medicine.strength, related.medicine.form].filter(Boolean).join(' ')}
                    status={t('pub.cat.notEqual')}
                    statusTone="warn"
                    chevron
                  />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <div className="relative mt-12 overflow-hidden rounded-sheet p-6 text-white sm:p-8" style={panelStyle}>
        <div className="relative flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
            <ShieldCheck className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 text-base leading-relaxed">
            {/* Disclaimer already stated once under the hero — not
                repeated here (re-audit 5 dedupe). */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-bold">{t('pub.cat.need')}</span>
              <Link prefetch={false} href="/app/medicines" className="pressable inline-flex min-h-12 items-center gap-1.5 rounded-full bg-sw-lime px-5 font-bold text-sw-forest outline-none transition duration-200 ease-out hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-lime/60">
                {t('pub.cat.searchApp')} <ArrowRight className="h-4 w-4 rtl:-scale-x-100" aria-hidden />
              </Link>
              <span>{t('pub.cat.or')}</span>
              <Link prefetch={false} href="/pharmacies" className="pressable inline-flex min-h-12 items-center rounded-full border border-white/40 px-4 font-bold text-sw-cream outline-none transition-colors hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-sw-lime/60">{t('pub.cat.verifiedPharmacies')}</Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Graceful catalogue failure (DB/API down): honest error + retry,
 *  never the generic boundary with its false claims. */
export function CatalogueLoadError({ retryHref }: { retryHref: string }) {
  const t = useT()
  return (
    <section className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-6 sm:py-16">
      <div role="alert" className="rounded-sheet border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed text-sw-ink sm:p-8">
        <h1 className="text-2xl font-semibold tracking-[-0.01em] text-sw-forest">{t('error.500.title')}</h1>
        <p className="mt-3 text-sw-muted">{t('pub.dir.error')}</p>
        <p className="mt-5 flex flex-wrap items-center gap-3">
          <Link prefetch={false} href={retryHref} className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-5 font-bold text-white outline-none transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60">
            {t('common.retry')}
          </Link>
          <Link prefetch={false} href="/medicines" className="pressable inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-5 font-bold text-sw-forest outline-none transition hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            {t('pub.cat.searchPage')}
          </Link>
        </p>
      </div>
    </section>
  )
}
