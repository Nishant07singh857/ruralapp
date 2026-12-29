'use client'
// Help FAQ search (report §4: help had no search). Client island over
// the already-localised FAQ items passed from the server view —
// filtering is instant and offline-safe, no extra fetch. Labels come
// from the caller so this stays language-agnostic.
import * as React from 'react'
import { Search, X } from 'lucide-react'

export interface HelpFaqItem {
  q: string
  a: string
}

export function HelpFaqSearch({
  items,
  searchLabel,
  clearLabel,
  noResultsLabel,
  showingTemplate,
}: {
  items: HelpFaqItem[]
  searchLabel: string
  clearLabel: string
  noResultsLabel: string
  /** e.g. "Showing {shown} of {total}" — a plain string, because a
   * function prop cannot cross the server/client boundary (that was
   * the /help crash). */
  showingTemplate: string
}) {
  const [query, setQuery] = React.useState('')
  const inputRef = React.useRef<HTMLInputElement>(null)
  const needle = query.trim().toLowerCase()
  const visible = needle
    ? items.filter((i) => `${i.q} ${i.a}`.toLowerCase().includes(needle))
    : items
  return (
    <div>
      <div className="flex min-h-14 max-w-xl items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card py-1 pe-1.5 ps-5 transition focus-within:border-sw-olive focus-within:ring-[3px] focus-within:ring-sw-olive/40">
        <Search className="h-5 w-5 shrink-0 text-sw-muted" aria-hidden />
        <label className="sr-only" htmlFor="help-faq-search">{searchLabel}</label>
        <input
          id="help-faq-search"
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchLabel}
          autoComplete="off"
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-sw-ink outline-none placeholder:text-sw-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {query ? (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={() => { setQuery(''); inputRef.current?.focus() }}
            className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
      </div>
      {needle ? (
        <p role="status" className="mt-3 text-base font-semibold text-sw-muted">
          {showingTemplate.replace('{shown}', String(visible.length)).replace('{total}', String(items.length))}
        </p>
      ) : null}
      {visible.length === 0 ? (
        <div className="mt-4 rounded-sheet border border-sw-hairline bg-sw-card p-6 text-base leading-relaxed text-sw-muted">
          <p>{noResultsLabel}</p>
          <button
            type="button"
            onClick={() => { setQuery(''); inputRef.current?.focus() }}
            className="pressable mt-4 inline-flex min-h-12 items-center rounded-full border border-input bg-sw-card px-5 font-bold text-sw-forest outline-none transition hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
          >
            {clearLabel}
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {visible.map((item) => (
            <details
              key={item.q}
              name="help-faq"
              className="group overflow-hidden rounded-card border border-sw-hairline bg-sw-card transition-colors duration-200 ease-out open:border-sw-olive/40 open:bg-sw-sage/70 dark:open:bg-white/10"
            >
              <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3.5 px-5 py-3 text-base font-semibold leading-snug text-sw-forest outline-none marker:hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 sm:px-6 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1 break-words">{item.q}</span>
                <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-mint text-xl leading-none text-sw-forest transition duration-300 ease-out group-open:rotate-45 group-open:bg-sw-forest group-open:text-sw-lime">+</span>
              </summary>
              <p className="mx-5 border-t border-sw-hairline/80 pb-5 pt-4 text-base leading-relaxed text-sw-muted motion-safe:animate-[slide-up-fade_0.25s_ease-out] sm:mx-6">{item.a}</p>
            </details>
          ))}
        </div>
      )}
    </div>
  )
}
