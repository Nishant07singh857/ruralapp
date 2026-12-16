'use client'

// Deep-linkable legal pages: /legal/privacy etc. open the existing
// LegalDialog (single source of legal copy, in common/legal.tsx) over a
// simple landing, so legal URLs can be shared/indexed without duplicating
// the documents. Closing the dialog returns to the public home.
import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAppStore, type LegalPage } from '@/store/app-store'
import { LegalDialog } from '@/components/app/common/legal'
import { PublicShell } from '../../_components'
import { useT } from '@/components/app/common/use-t'

export function LegalRouteClient({ page, title }: { page: LegalPage; title: string }) {
  const t = useT()
  const router = useRouter()
  const legalPage = useAppStore((s) => s.legalPage)
  const setLegalPage = useAppStore((s) => s.setLegalPage)
  const openedRef = React.useRef(false)

  React.useEffect(() => {
    setLegalPage(page)
    openedRef.current = true
    return () => setLegalPage(null)
  }, [page, setLegalPage])

  React.useEffect(() => {
    if (openedRef.current && legalPage === null) {
      router.push('/')
    }
  }, [legalPage, router])

  return (
    <PublicShell>
      <section className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 sm:py-24">
        <div className="rounded-[2rem] border border-sw-hairline bg-sw-card px-6 py-10 text-center sm:px-10">
          <p className="text-sm font-semibold text-sw-forest">✦ {t('app.name')}</p>
          <h1 className="mt-3 text-3xl font-medium tracking-tight text-sw-forest sm:text-4xl">{title}</h1>
          <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-sw-muted">
            {t('pubv2.legal.opening')}{' '}
            <button type="button" onClick={() => setLegalPage(page)} className="pressable inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest hover:underline">
              {t('pubv2.legal.openHere')}
            </button>
            {', '}{t('pubv2.legal.orReturn')}{' '}
            <Link href="/" className="pressable inline-flex min-h-12 items-center rounded-full px-2 font-bold text-sw-forest hover:underline">
              {t('pubv2.legal.home')}
            </Link>
            .
          </p>
        </div>
      </section>
      <LegalDialog page={legalPage} />
    </PublicShell>
  )
}
