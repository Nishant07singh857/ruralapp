import type { Metadata } from 'next'
import { AppShell } from '@/components/app/app-shell'

// Route page for /pharmacy-register — the view is derived from the pathname by
// AppShell (see src/lib/routes.ts). Signed-in app/auth screens are never
// indexed; public SEO pages live under src/app/(public)/.
export const metadata: Metadata = {
  title: 'Pharmacy Register Karein',
  robots: { index: false, follow: false },
}

export default function Page() {
  return <AppShell />
}
