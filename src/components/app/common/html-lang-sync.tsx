'use client'

import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { bcp47ForLang, dirForLang, renderedLangForChoice } from '@/lib/i18n/registry'
import { LANG_CHOSEN_KEY, LANG_COOKIE, firstVisitLang, isEnabledLang } from '@/lib/i18n'

// WCAG 3.1.1 (Language of Page): <html lang> must match the language the
// UI is actually rendered in, or screen readers use the wrong voice/
// pronunciation. The server renders lang from the swasth-lang cookie
// (app/layout.tsx, English default with no cookie); this syncs the
// attribute after hydration and on every language switch, adopting a
// cookie-only choice into the store so the two never disagree.

export function HtmlLangSync() {
  const chosenLang = useAppStore((s) => s.lang) as Lang
  // Beta packs render majority Hindi (core subset + Hindi fallback),
  // so the document declares Hindi/ltr — never ur-IN/rtl over a
  // Hindi body (re-audit 7, renderedLangForChoice). The choice itself
  // stays in the store/picker and its core strings still translate.
  const lang = renderedLangForChoice(chosenLang)
  const setLang = useAppStore((s) => s.setLang)
  // First visit (owner rule 2026-12-24): with no explicit choice
  // stored the default is English, whatever the browser language.
  // Runs once after hydration (SSR/first render match);
  // the store merge covers returning visitors with persisted state,
  // this covers the no-stored-state case merge never sees. An
  // explicit choice (LANG_CHOSEN_KEY) is never overridden.
  React.useEffect(() => {
    try {
      if (!localStorage.getItem(LANG_CHOSEN_KEY)) {
        // Cookie-only explicit choice (re-audit 6): the server rendered
        // that language from the swasth-lang cookie, but the store
        // still held the English default, so <html lang> flipped back
        // to en-IN under a Hindi UI. The cookie only ever mirrors an
        // explicit pick, so adopt it as the choice on this device.
        const m = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=([^;]*)`))
        const cookieLang = m ? decodeURIComponent(m[1]).trim().toLowerCase() : ''
        if (cookieLang && cookieLang !== 'en' && isEnabledLang(cookieLang)) {
          localStorage.setItem(LANG_CHOSEN_KEY, cookieLang)
          if (useAppStore.getState().lang !== cookieLang) setLang(cookieLang)
          return
        }
        const first = firstVisitLang(navigator.languages)
        if (first !== useAppStore.getState().lang) setLang(first)
      }
    } catch {
      // storage unavailable: keep the store default
    }
  }, [setLang])
  React.useEffect(() => {
    document.documentElement.lang = bcp47ForLang(lang)
    // dir follows the RENDERED language: ltr while beta packs fall
    // back to Hindi; a future full-parity RTL pack flips the layout
    // via dir (Tailwind logical utilities follow automatically).
    document.documentElement.dir = dirForLang(lang)
  }, [lang])
  return null
}
