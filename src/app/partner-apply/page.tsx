import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AppShell } from '@/components/app/app-shell'

// Route page for /partner-apply — partner application form (pharmacy /
// doctor / lab / delivery / ASHA); the view is derived from the
// pathname by AppShell (see src/lib/routes.ts). Login opens only
// after admin approval. Never indexed.
export const metadata: Metadata = {
  title: 'Apply as a partner',
  robots: { index: false, follow: false },
}

export default async function Page() {
  // Cookie presence only (no verification): with no session cookie the
  // auth screen server-renders immediately instead of a loading shell
  // (LCP); with one, AppShell waits for session restore as before.
  const hasSessionCookie = !!(await cookies()).get('swasth-token')?.value
  return <AppShell hasSessionCookie={hasSessionCookie} />
}
