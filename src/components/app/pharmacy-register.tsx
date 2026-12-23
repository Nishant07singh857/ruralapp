'use client'
// Retired duplicate pharmacy registration (audit Part 1 #3/#4/#28/#29):
// this form had weaker verification than /partner-apply and its sticky
// bar covered the first input on phones. Every entry point now goes to
// the single partner application with licence upload + approval gate.
import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'

export function PharmacyRegisterScreen() {
  const t = useT()
  const router = useRouter()
  React.useEffect(() => {
    router.replace('/partner-apply?role=PHARMACY')
  }, [router])
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-dvh outline-none flex-col items-center justify-center gap-4 bg-sw-cream px-5 text-center text-sw-ink">
      <Loader2 className="h-8 w-8 animate-spin text-sw-olive" aria-hidden />
      <p role="status" className="text-base text-sw-muted">{t('common.loading')}</p>
      <Link
        href="/partner-apply?role=PHARMACY"
        className="pressable inline-flex min-h-12 items-center rounded-full bg-sw-forest px-6 font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
      >
        {t('auth.partnerApply')}
      </Link>
    </main>
  )
}
