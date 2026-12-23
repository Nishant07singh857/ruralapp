'use client'

import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { i18nVersion, loadLanguage, subscribeI18n, translate, translatePlural } from '@/lib/i18n'

export function useT() {
  const lang = useAppStore((s) => s.lang) as Lang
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
