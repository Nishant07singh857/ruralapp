'use client'

import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { i18nVersion, loadLanguage, seedLanguageDict, subscribeI18n, translate, translatePlural } from '@/lib/i18n'

/**
 * Server-rendered initial language (fix round 4). When the
 * swasth-lang cookie says Hindi, the server renders public/auth in
 * Hindi and ships the public/auth subset; this provider seeds that
 * subset and makes useT() resolve Hindi for the SSR + first client
 * render, so there is no English flash while the store rehydrates.
 * Once the store itself holds the chosen language (rehydration or a
 * fresh pick in the selector), the store wins and the override
 * retires — switching back to English works immediately.
 */
const InitialLangContext = React.createContext<Lang | null>(null)

export function InitialLangProvider({
  lang,
  dict,
  children,
}: {
  lang: Lang
  dict?: Record<string, string>
  children: React.ReactNode
}) {
  // Seed during render (server + first client render alike) so the
  // very first translate() already sees the Hindi subset. Idempotent:
  // the subset merges under any fuller pack already cached.
  if (dict && lang !== 'en') seedLanguageDict(lang, dict)
  const storeLang = useAppStore((s) => s.lang) as Lang
  const [synced, setSynced] = React.useState(false)
  React.useEffect(() => {
    if (storeLang === lang) setSynced(true)
  }, [storeLang, lang])
  const effective = synced || lang === 'en' ? null : lang
  return <InitialLangContext.Provider value={effective}>{children}</InitialLangContext.Provider>
}

/** Language useT() will actually render (store, or the server-seeded
 *  initial language until the store catches up). Chrome that shows
 *  the current language name must use this, not the raw store. */
export function useEffectiveLang(): Lang {
  const storeLang = useAppStore((s) => s.lang) as Lang
  const initial = React.useContext(InitialLangContext)
  return initial && storeLang === 'en' ? initial : storeLang
}

export function useT() {
  const lang = useEffectiveLang()
  // Dictionaries are per-language lazy chunks: trigger the load for the
  // active language and re-render when it (or the fallback) lands.
  React.useSyncExternalStore(subscribeI18n, i18nVersion, i18nVersion)
  React.useEffect(() => {
    void loadLanguage(lang)
  }, [lang])
  const version = i18nVersion()
  const t = React.useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    // version: dictionary chunk landing must produce a fresh t
    [lang, version],
  )
  // Plural-aware form (audit D-8): t.plural('pat2.orders.itemsCount', n)
  // picks the `.one`/`.other` dictionary form via Intl.PluralRules and
  // digit-localizes the count. Extra vars (names, date, ...) pass through.
  const plural = React.useCallback(
    (key: string, count: number, vars?: Record<string, string | number>) =>
      translatePlural(lang, key, count, vars),
    [lang, version],
  )
  return React.useMemo(() => Object.assign(t, { plural }), [t, plural])
}
