import type { Metadata } from 'next'
import { AppShell } from '@/components/app/app-shell'

// Route page for /admin/verify — the view is derived from the pathname
// by AppShell (see src/lib/routes.ts). Signed-in app/auth screens are
// never indexed; public SEO pages live under src/app/(public)/.
// (Panel audit 2026-12-25: this route used to render the verify queue
// standalone — no sidebar, language, dark toggle, notifications or
// logout. AppShell gives it the same chrome as every admin screen.)
export const metadata: Metadata = {
  title: 'Verify registrations',
  robots: { index: false, follow: false },
}

export default function Page() {
  return <AppShell />
}
