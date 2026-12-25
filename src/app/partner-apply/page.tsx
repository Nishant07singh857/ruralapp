import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AppShell } from '@/components/app/app-shell'
import { initialLangFromCookie } from '@/lib/i18n/server-lang'

// Route page for /partner-apply — partner application form (pharmacy /
// doctor / lab / delivery / ASHA); the view is derived from the
// pathname by AppShell (see src/lib/routes.ts). Login opens only
// after admin approval. Never indexed.
export const metadata: Metadata = {
  title: 'Apply as a partner',
  robots: { index: false, follow: false },
}

export default async function Page({ searchParams }: { searchParams: Promise<{ role?: string | string[] }> }) {
  // Cookie presence only (no verification): with no session cookie the
  // auth screen server-renders immediately instead of a loading shell
  // (LCP); with one, AppShell waits for session restore as before.
  const hasSessionCookie = !!(await cookies()).get('swasth-token')?.value
  const initial = await initialLangFromCookie()
  const roleParam = (await searchParams).role
  const partnerRole = (Array.isArray(roleParam) ? roleParam[0] : roleParam) ?? null
  return <AppShell hasSessionCookie={hasSessionCookie} initialLang={initial.lang} initialDict={initial.dict} partnerRole={partnerRole} />
}
