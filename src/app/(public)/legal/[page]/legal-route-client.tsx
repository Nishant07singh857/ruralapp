'use client'

// Deep-linkable legal pages: /legal/privacy etc. render the FULL
// document inline (single source of legal copy, in common/legal.tsx
// LegalDocument). Re-audit 2026-12-24: the previous version only
// auto-opened a dialog over an index landing, so the page itself had
// no document body — Terms/Privacy links from auth landed on an
// empty-looking page. Now the text is in the page, with the other
// documents listed below it. No dialog, no spinner, no redirect.
import Link from 'next/link'
import type { LegalPage } from '@/store/app-store'
import { LegalDocument } from '@/components/app/common/legal'
import { PublicShell } from '../../_components'
import { ArrowLeft, ChevronRight, FileText } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'

export function LegalRouteClient({ page, title }: { page: LegalPage; title: string }) {
  const t = useT()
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
        <Eyebrow>{t('pub6.legal.eyebrow')}</Eyebrow>
        <h1 className="sw-home-title mt-3 text-3xl font-semibold leading-[1.12] tracking-[-0.015em] text-sw-forest sm:text-4xl">{title}</h1>
        <p className="mt-4">
          <Link href="/" prefetch={false} className="pressable inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 font-bold text-sw-forest outline-none transition duration-200 hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50">
            <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
            {t('pub.nav.home')}
          </Link>
        </p>

        <div className="mt-8">
          <LegalDocument page={page} />
        </div>

        <h2 className="mt-12 text-2xl font-semibold tracking-[-0.01em] text-sw-forest">{t('pub6.legal.other')}</h2>
        <nav aria-label={t('pub6.legal.other')} className="mt-5 overflow-hidden rounded-sheet border border-sw-hairline bg-sw-card">
          {docs.map((d, i) => (
            <Link
              key={d.page}
              href={`/legal/${d.page}`}
              prefetch={false}
              aria-current={d.page === page ? 'page' : undefined}
              className={`flex min-h-14 items-center gap-3.5 px-5 py-3 outline-none transition-colors duration-200 ease-out hover:bg-sw-sage/70 dark:hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 sm:px-6 ${i > 0 ? 'border-t border-sw-hairline' : ''} ${d.page === page ? 'bg-sw-mint/70 dark:bg-white/10' : ''}`}
            >
              {/* Document icon, not initials-in-a-circle (AI tell). */}
              <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <FileText className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 text-base font-semibold leading-snug text-sw-ink">{d.label}</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-sw-muted rtl:rotate-180" aria-hidden />
            </Link>
          ))}
        </nav>
      </section>
    </PublicShell>
  )
}
