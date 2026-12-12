'use client'

import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { i18nVersion, loadLanguage, subscribeI18n, translate } from '@/lib/i18n'

export function useT() {
  const lang = useAppStore((s) => s.lang) as Lang
  // Dictionaries are per-language lazy chunks: trigger the load for the
  // active language and re-render when it (or the fallback) lands.
  React.useSyncExternalStore(subscribeI18n, i18nVersion, i18nVersion)
  React.useEffect(() => {
    void loadLanguage(lang)
  }, [lang])
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars)
}
