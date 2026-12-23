'use client'

import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { bcp47ForLang, dirForLang } from '@/lib/i18n/registry'
import { LANG_CHOSEN_KEY, firstVisitLang } from '@/lib/i18n'

// WCAG 3.1.1 (Language of Page): <html lang> must match the language the
// UI is actually rendered in, or screen readers use the wrong voice/
// pronunciation. The server renders lang="hi" (Hindi-first default in
// app/layout.tsx); the user's chosen locale lives in the zustand store
// (localStorage), so only the client can know it. This syncs the
// attribute after hydration and on every language switch.

export function HtmlLangSync() {
  const lang = useAppStore((s) => s.lang) as Lang
  const setLang = useAppStore((s) => s.setLang)
  // First visit (audit P0): with no explicit choice stored, follow
  // the browser language — Hindi browser opens in Hindi, else
  // English. Runs once after hydration (SSR/first render match);
  // the store merge covers returning visitors with persisted state,
  // this covers the no-stored-state case merge never sees. An
  // explicit choice (LANG_CHOSEN_KEY) is never overridden.
  React.useEffect(() => {
    try {
      if (!localStorage.getItem(LANG_CHOSEN_KEY)) {
        const first = firstVisitLang(navigator.languages)
        if (first !== useAppStore.getState().lang) setLang(first)
      }
    } catch {
      // storage unavailable: keep the store default
    }
  }, [setLang])
  React.useEffect(() => {
    document.documentElement.lang = bcp47ForLang(lang)
    // RTL languages (Urdu today; Kashmiri/Sindhi when enabled) flip the
    // whole layout via dir — Tailwind logical utilities (ms-/me-/ps-/pe-/
    // start/end) follow automatically.
    document.documentElement.dir = dirForLang(lang)
  }, [lang])
  return null
}
