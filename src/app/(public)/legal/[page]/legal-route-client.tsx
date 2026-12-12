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

export function LegalRouteClient({ page, title }: { page: LegalPage; title: string }) {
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
      <section className="mx-auto max-w-3xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
        <p className="mt-3 text-muted-foreground">
          दस्तावेज़ खुल रहा है… अगर न खुले तो{' '}
          <button type="button" onClick={() => setLegalPage(page)} className="font-medium text-primary hover:underline">
            यहाँ दबाइए
          </button>
          , या{' '}
          <Link href="/" className="font-medium text-primary hover:underline">
            home page
          </Link>{' '}
          पर लौटिए।
        </p>
      </section>
      <LegalDialog page={legalPage} />
    </PublicShell>
  )
}
