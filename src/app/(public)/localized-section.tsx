'use client'

// Language swap for server-rendered public sections (see server-t.ts).
// The server HTML (English, default language) is passed as `server`
// and renders as-is — no section JS in first load. Only when the
// user's chosen language (Profile/Settings, persisted store) is not
// English do we lazy-load the client variant of the same view, which
// re-renders with useT() in that language. The swap happens after
// mount, so hydration always matches the server HTML first.
import * as React from 'react'
import dynamic from 'next/dynamic'
import { useAppStore } from '@/store/app-store'

const CLIENT_VARIANTS = {
  home: dynamic(() => import('./home-sections').then((m) => m.HomeSectionsClient)),
  medicines: dynamic(() => import('./page-sections').then((m) => m.MedicinesSectionClient)),
  pharmacies: dynamic(() => import('./page-sections').then((m) => m.PharmaciesSectionClient)),
  doctors: dynamic(() => import('./page-sections').then((m) => m.DoctorsSectionClient)),
  labs: dynamic(() => import('./page-sections').then((m) => m.LabsSectionClient)),
  help: dynamic(() => import('./page-sections').then((m) => m.HelpSectionClient)),
  accessibility: dynamic(() => import('./page-sections').then((m) => m.AccessibilitySectionClient)),
} as const

export type LocalizedSectionName = keyof typeof CLIENT_VARIANTS

export function LocalizedSection({
  name,
  server,
}: {
  name: LocalizedSectionName
  server: React.ReactNode
}) {
  const lang = useAppStore((s) => s.lang)
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])
  if (mounted && lang !== 'en') {
    const ClientVariant = CLIENT_VARIANTS[name]
    return <ClientVariant />
  }
  return <>{server}</>
}
