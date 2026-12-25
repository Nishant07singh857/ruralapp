import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { AppShell } from '@/components/app/app-shell'
import { initialLangFromCookie } from '@/lib/i18n/server-lang'
import { googleConfig } from '@/lib/google-config'

// Route page for /register — the view is derived from the pathname by
// AppShell (see src/lib/routes.ts). Signed-in app/auth screens are never
// indexed; public SEO pages live under src/app/(public)/.
export const metadata: Metadata = {
  title: 'Register',
  robots: { index: false, follow: false },
}

export default async function Page() {
  // Cookie presence only (no verification): with no session cookie the
  // auth screen server-renders immediately instead of a loading shell
  // (LCP); with one, AppShell waits for session restore as before.
  const hasSessionCookie = !!(await cookies()).get('swasth-token')?.value
  const initial = await initialLangFromCookie()
  // Google availability in the initial payload: first paint shows the
  // real button or the honest note, never a ~5s checking box.
  return <AppShell hasSessionCookie={hasSessionCookie} initialLang={initial.lang} initialDict={initial.dict} googleClientId={googleConfig()?.clientId ?? null} />
}
