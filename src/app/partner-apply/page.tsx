import type { Metadata } from 'next'
import { AppShell } from '@/components/app/app-shell'

// Route page for /partner-apply — partner application form (pharmacy /
// doctor / lab / delivery / ASHA); the view is derived from the
// pathname by AppShell (see src/lib/routes.ts). Login opens only
// after admin approval. Never indexed.
export const metadata: Metadata = {
  title: 'Apply as a partner',
  robots: { index: false, follow: false },
}

export default function Page() {
  return <AppShell />
}
