import type { Metadata } from 'next'
import { AppShell } from '@/components/app/app-shell'

export const metadata: Metadata = {
  title: 'Assisted Order',
  robots: { index: false, follow: false },
}

export default function Page() {
  return <AppShell />
}
