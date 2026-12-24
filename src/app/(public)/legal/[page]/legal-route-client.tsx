'use client'

// Deep-linkable legal pages: /legal/privacy etc. open the existing
// LegalDialog (single source of legal copy, in common/legal.tsx) over a
// simple landing, so legal URLs can be shared/indexed without duplicating
// the documents. Closing the dialog returns to the page the visitor
// came from (same-origin referrer, e.g. /help or /medicines); a direct
// deep link stays on this landing — never dumped home, never a stuck
// spinner. The landing itself is a proper document index.
import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAppStore, type LegalPage } from '@/store/app-store'
import { LegalDialog } from '@/components/app/common/legal'
import { PublicShell } from '../../_components'
import { ArrowLeft, FileText } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { RichRow } from '@/components/design/rich-row'

export function LegalRouteClient({ page, title }: { page: LegalPage; title: string }) {
  const t = useT()
  const router = useRouter()
  const legalPage = useAppStore((s) => s.legalPage)
  const setLegalPage = useAppStore((s) => s.setLegalPage)
  // The dialog is "seen open" only once the store actually carries this
  // page; reacting to the initial null (before setLegalPage lands)
  // would treat every /legal/* deep link as already closed.
  const seenOpenRef = React.useRef(false)
  // Where closing should return to: the same-origin page that linked
  // here. Captured once on mount; null for direct deep links.
  const returnPathRef = React.useRef<string | null>(null)

  React.useEffect(() => {
    try {
      const prev = sessionStorage.getItem('swasth-prev-path')
      if (prev && prev.startsWith('/') && !prev.startsWith('/legal/')) {
        returnPathRef.current = prev
        return
      }
      const ref = document.referrer ? new URL(document.referrer) : null
      if (
        ref &&
        ref.origin === window.location.origin &&
        !ref.pathname.startsWith('/legal/')
      ) {
        returnPathRef.current = `${ref.pathname}${ref.search}`
      }
    } catch {
      returnPathRef.current = null
    }
  }, [])

  React.useEffect(() => {
    setLegalPage(page)
    return () => setLegalPage(null)
  }, [page, setLegalPage])

  React.useEffect(() => {
    if (legalPage === page) {
      seenOpenRef.current = true
    } else if (seenOpenRef.current && legalPage === null) {
      seenOpenRef.current = false
      const back = returnPathRef.current
      if (back) router.push(back)
      // No referrer: stay on the landing index below.
    }
  }, [legalPage, page, router])

  const docs: Array<{ page: LegalPage; label: string }> = [
    { page: 'privacy', label: t('pub.foot.privacy') },
    { page: 'terms', label: t('pub.foot.terms') },
    { page: 'refund', label: t('pub.foot.refund') },
    { page: 'shipping', label: t('pub6.legal.shipping') },
    { page: 'disclaimer', label: t('pub6.legal.disclaimer') },
    { page: 'accessibility', label: t('pub.foot.accessibility') },
    { page: 'cookie', label: t('pub6.legal.cookie') },
    { page: 'acceptable-use', label: t('pub6.legal.acceptableUse') },
    { page: 'security', label: t('pub6.legal.security') },
    { page: 'responsible-disclosure', label: t('pub6.legal.responsibleDisclosure') },
  ]
  return (
    <PublicShell>
      <section className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-6 sm:py-16">
        <div className="relative overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card px-6 py-10 text-center shadow-[0_28px_56px_-40px_rgba(11,59,54,0.55)] sm:px-10">
          <span className="relative mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <FileText className="h-8 w-8" aria-hidden />
          </span>
          <div className="relative mt-5 flex justify-center">
            <Eyebrow>{t('pub6.legal.eyebrow')}</Eyebrow>
          </div>
          <h1 className="sw-home-title relative mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.015em] text-sw-forest sm:text-4xl">{title}</h1>
          <div className="relative mt-7 flex flex-wrap items-center justify-center gap-3">
            <button type="button" onClick={() => setLegalPage(page)} className="pressable inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-6 font-bold text-white outline-none transition duration-200 hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <FileText className="h-5 w-5" aria-hidden />
              {title}
            </button>
            <Link href="/" prefetch={false} className="pressable inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-6 font-bold text-sw-forest outline-none transition duration-200 hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
              <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
              {t('pub.nav.home')}
            </Link>
          </div>
        </div>

        <h2 className="mt-12 text-2xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub6.legal.other')}</h2>
        <nav aria-label={t('pub6.legal.other')} className="mt-5 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
          {docs.map((d, i) => (
            <Link
              key={d.page}
              href={`/legal/${d.page}`}
              prefetch={false}
              aria-current={d.page === page ? 'page' : undefined}
              className={`block outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 ${i > 0 ? 'border-t border-sw-hairline' : ''} ${d.page === page ? 'bg-sw-mint/70 dark:bg-white/10' : ''}`}
            >
              <RichRow avatarText={d.label} title={d.label} chevron className="rounded-none border-0 bg-transparent px-5 py-4 sm:px-6" />
            </Link>
          ))}
        </nav>
      </section>
      <LegalDialog page={legalPage} />
    </PublicShell>
  )
}
