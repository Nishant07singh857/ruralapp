// Shared chrome for the public (indexable) pages. Server components only —
// these pages must render fast on low-end phones and be fully crawlable
// without JavaScript. English-default copy; no invented stats, prices,
// testimonials or availability claims anywhere on public pages.
import type { Metadata } from 'next'
import Link from 'next/link'
import { PublicFooter, PublicHeader } from './public-chrome'
export { PublicFooter, PublicHeader }
import dynamic from 'next/dynamic'

// Voice operation for guests too (jo bole vo khule): lazy client island,
// public pages stay server-rendered and crawlable without it.
const VoiceOperator = dynamic(() =>
  import('@/components/app/common/voice-operator').then((m) => m.VoiceOperator),
)

export function publicMetadata({
  title,
  description,
  path,
}: {
  title: string
  description: string
  path: string
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: 'Swasth',
      locale: 'en_IN',
      title: `${title} | Swasth`,
      description,
      url: path,
    },
    twitter: {
      card: 'summary',
      title: `${title} | Swasth`,
      description,
    },
    robots: { index: true, follow: true },
  }
}

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col bg-sw-cream text-sw-ink">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <PublicFooter />
      <VoiceOperator />
    </div>
  )
}

export function CtaRow({
  primary,
  secondary,
}: {
  primary: { href: string; label: string }
  secondary?: { href: string; label: string }
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <Link
        href={primary.href}
        className="pressable inline-flex min-h-14 items-center gap-2 rounded-full bg-sw-forest py-1.5 pe-1.5 ps-6 text-base font-bold text-white outline-none transition duration-200 ease-out hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
      >
        {primary.label}
        <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-sw-lime text-lg text-sw-forest">↗</span>
      </Link>
      {secondary ? (
        <Link
          href={secondary.href}
          prefetch={false}
          className="pressable inline-flex min-h-14 items-center rounded-full border border-sw-hairline bg-sw-card px-6 py-3 text-base font-bold text-sw-forest outline-none transition duration-200 ease-out hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
        >
          {secondary.label}
        </Link>
      ) : null}
    </div>
  )
}

export interface FaqItem {
  q: string
  a: string
}

export function FaqList({ items }: { items: FaqItem[] }) {
  return (
    <div className="divide-y divide-sw-hairline rounded-[1.25rem] border border-sw-hairline bg-sw-card">
      {items.map((item) => (
        <details key={item.q} className="group px-6 py-2">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-sw-forest marker:hidden [&::-webkit-details-marker]:hidden">
            {item.q}
            <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-mint text-xl leading-none text-sw-forest transition-transform motion-safe:group-open:rotate-45">+</span>
          </summary>
          <p className="pb-4 text-base leading-relaxed text-sw-muted">{item.a}</p>
        </details>
      ))}
    </div>
  )
}

/** JSON-LD structured data; content must mirror what is visible on the page. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return (
    <script
      type="application/ld+json"
      // Escape '<' so copy can never break out of the script tag.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  )
}

export function faqJsonLd(items: FaqItem[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
}
