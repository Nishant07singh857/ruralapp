'use client'

import { useAppStore, type Lang } from '@/store/app-store'
import { translate } from '@/lib/i18n'

export function useT() {
  const lang = useAppStore((s) => s.lang) as Lang
  return (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars)
}
