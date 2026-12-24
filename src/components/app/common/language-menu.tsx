'use client'

// Compact language selector pill. One shared menu for the public
// header, auth header and the signed-in topbar (work roles keep it on
// phones too — re-audit 2B; patient phones use Profile + voice).
// Default language is English always (owner rule 2026-12-24); this
// selector is how Hindi (or any of the 13 enabled languages) is
// chosen explicitly, and that choice persists via chooseLanguage
// (localStorage flag + store + server profile when signed in),
// dynamically imported so the public first load does not pay for the
// api/toast chunk. Beta packs carry their honest beta/machine-draft
// warning (lang.betaNote + lang.machineDraft).
//
// ARIA pattern (re-audit 2B): menu button + menu of menuitemradio
// rows. Opening moves focus to the current language; ArrowUp/Down,
// Home/End move between rows; Escape/Tab closes; choosing or
// escaping returns focus to the trigger pill.
import * as React from 'react'
import { Check, ChevronDown, Globe } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { useEffectiveLang, useT } from '@/components/app/common/use-t'
import { ENABLED_LANGUAGES, LANG_CHOSEN_KEY, LANG_COVERAGE, languageInfo, writeLangCookie } from '@/lib/i18n'

export function LanguageMenu({
  className = '',
  align = 'end',
  compact = false,
}: {
  className?: string
  /** Panel edge alignment: 'start' when the pill sits at the left
   *  edge (phone rail), 'center' mid-header (auth), 'end' default. */
  align?: 'start' | 'center' | 'end'
  /** Phone work-panel topbar: short label + no chevron below 600px so
   *  logo/theme/bell/avatar still fit; full pill from 600px up. */
  compact?: boolean
}) {
  const t = useT()
  const lang = useEffectiveLang()
  const setLang = useAppStore((s) => s.setLang)
  const [open, setOpen] = React.useState(false)
  const [canScrollDown, setCanScrollDown] = React.useState(false)
  const listRef = React.useRef<HTMLUListElement>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const current = languageInfo(lang)

  const close = React.useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  // Initial focus: the selected language row, so keyboard users land
  // on "where they are" and can arrow from there.
  React.useEffect(() => {
    if (!open) return
    const idx = Math.max(0, ENABLED_LANGUAGES.findIndex((l) => l.code === lang))
    itemRefs.current[idx]?.focus()
    const el = listRef.current
    if (el) setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 4)
    // Only on open — lang changing while open means a choice was made
    // and the menu is closing anyway.
  }, [open])

  React.useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open])

  const choose = (code: Lang) => {
    close(true)
    // No early return for the current language (re-audit 2B): tapping
    // the already-active language is still an explicit choice and
    // must persist (flag + server profile), otherwise the next login
    // could silently switch it away.
    void import('@/components/app/layout/language-picker')
      .then((m) => m.chooseLanguage(code, setLang, false))
      .catch(() => {
        // Chunk failed (offline/flaky network): the choice must still
        // apply and persist locally; server sync happens next choice.
        try {
          localStorage.setItem(LANG_CHOSEN_KEY, code)
        } catch {
          // storage unavailable: store persist still remembers it
        }
        writeLangCookie(code)
        setLang(code)
      })
  }

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[]
    const idx = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      close(true)
    } else if (e.key === 'Tab') {
      setOpen(false)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(idx + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(idx - 1 + items.length) % items.length]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  return (
    <div ref={rootRef} className={`relative shrink-0 ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            setOpen(true)
          }
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('lang.change')}: ${current?.nativeName ?? lang}`}
        className="pressable inline-flex min-h-12 items-center gap-1.5 whitespace-nowrap rounded-full border border-input bg-sw-card py-1.5 pe-2.5 ps-3 text-sm font-bold text-sw-forest shadow-[0_10px_24px_-18px_rgba(11,59,54,0.55)] outline-none transition duration-200 ease-out hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 dark:bg-white/10 dark:text-sw-cream dark:hover:bg-white/15"
      >
        <Globe className="h-[18px] w-[18px] shrink-0 text-sw-olive dark:text-sw-lime" aria-hidden />
        <span className={`truncate ${compact ? 'max-w-[3.25rem] min-[600px]:max-w-[6.5rem]' : 'max-w-[6.5rem]'}`}>{current?.nativeName ?? lang}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-sw-muted transition-transform duration-200 dark:text-sw-cream/70 ${compact ? 'hidden min-[600px]:block' : ''} ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </button>
      {open ? (
        <div className={`absolute top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card text-sw-ink shadow-[0_32px_64px_-32px_rgba(7,42,38,0.65)] dark:bg-[#0d2f2a] dark:text-sw-cream ${align === 'start' ? 'start-0' : align === 'center' ? 'start-1/2 -translate-x-1/2' : 'end-0'}`}>
          <p className="border-b border-sw-hairline px-5 pb-2.5 pt-4 text-sm font-extrabold uppercase tracking-[0.14em] text-sw-olive dark:text-sw-lime">
            {t('lang.chooseTitle')}
          </p>
          <div className="relative">
          <ul
            ref={listRef}
            role="menu"
            aria-label={t('lang.change')}
            onKeyDown={onMenuKeyDown}
            onScroll={(e) => {
              const el = e.currentTarget
              setCanScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 4)
            }}
            className="max-h-[min(24rem,60dvh)] overflow-y-auto p-1.5"
          >
            {ENABLED_LANGUAGES.map((info, i) => {
              const code = info.code as Lang
              const selected = code === lang
              const beta = LANG_COVERAGE[code]?.beta
              return (
                <li key={info.code} role="none">
                  <button
                    ref={(el) => {
                      itemRefs.current[i] = el
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => choose(code)}
                    className={`flex min-h-12 w-full items-center gap-2.5 rounded-card px-3.5 py-2 text-start outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 ${
                      selected
                        ? 'bg-sw-forest text-sw-cream dark:bg-sw-lime dark:text-sw-forest'
                        : 'hover:bg-sw-sage dark:hover:bg-white/10'
                    }`}
                  >
                    <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base font-bold ${selected ? 'bg-sw-lime text-sw-forest' : 'bg-sw-mint text-sw-forest dark:bg-white/10 dark:text-sw-lime'}`}>
                      {info.glyph}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-bold leading-snug">{info.nativeName}</span>
                      <span className={`block truncate text-sm leading-snug ${selected ? 'text-sw-cream/75 dark:text-sw-forest/75' : 'text-sw-muted dark:text-sw-cream/65'}`}>
                        {info.englishName}
                      </span>
                    </span>
                    {beta ? (
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-semibold ${selected ? 'border-white/30 text-sw-cream/85 dark:border-sw-forest/30 dark:text-sw-forest/80' : 'border-sw-hairline text-sw-muted dark:border-white/20 dark:text-sw-cream/65'}`}>
                        {t('lang.beta')}
                      </span>
                    ) : null}
                    {selected ? <Check className="h-5 w-5 shrink-0 text-sw-lime dark:text-sw-forest" aria-hidden /> : null}
                  </button>
                </li>
              )
            })}
          </ul>
          {/* Scroll hint: the list used to cut mid-item with no cue
              that more languages sit below (re-audit). */}
          {canScrollDown ? (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex h-10 items-end justify-center bg-gradient-to-t from-sw-card to-transparent pb-1 dark:from-[#0d2f2a]">
              <ChevronDown className="h-5 w-5 animate-bounce text-sw-olive dark:text-sw-lime" />
            </div>
          ) : null}
          </div>
          {/* Beta footer only when the CURRENT language is a beta
              pack: Hindi/English users do not need the machine-draft
              warning on every open; beta rows keep their Beta badge
              either way, and choosing a beta language surfaces this
              note on the next open. */}
          {LANG_COVERAGE[lang]?.beta ? (
            <p role="note" className="border-t border-sw-hairline bg-sw-sage/70 px-5 py-3 text-sm leading-relaxed text-sw-muted dark:bg-white/5 dark:text-sw-cream/75">
              {t('lang.betaNote')}. {t('lang.machineDraft')}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
