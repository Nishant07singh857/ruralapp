'use client'
// Client variant of the homepage sections, lazy-loaded by
// localized-section.tsx only for non-English chosen languages.
// English visitors get the server-rendered view (home-sections-view)
// with no section JS in first load (Lighthouse LCP).
import { useT } from '@/components/app/common/use-t'
import { HomeSectionsView } from './home-sections-view'

export function HomeSectionsClient() {
  const t = useT()
  return <HomeSectionsView t={t} />
}
