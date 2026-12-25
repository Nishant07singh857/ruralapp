import type { Metadata } from 'next'
import { AppShell } from '@/components/app/app-shell'

// Route page for /app/insurance — the view is derived from the pathname
// by AppShell (see src/lib/routes.ts). Signed-in app/auth screens are
// never indexed; public SEO pages live under src/app/(public)/.
// (Panel audit 2026-12-25: this filesystem route was missing, so a
// refresh/deep-link on the sidebar's Insurance entry returned 404.)
export const metadata: Metadata = {
  title: 'Insurance',
  robots: { index: false, follow: false },
}

export default function Page() {
  return <AppShell />
}
