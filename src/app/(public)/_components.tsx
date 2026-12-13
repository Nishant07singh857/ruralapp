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
    <div className="flex min-h-screen flex-col bg-background text-foreground">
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
        className="inline-flex min-h-12 items-center rounded-full bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-parcha transition hover:bg-primary/90 active:scale-[0.98]"
      >
        {primary.label}
      </Link>
      {secondary ? (
        <Link
          href={secondary.href}
          className="inline-flex min-h-12 items-center rounded-full border border-border bg-card px-6 py-3 text-sm font-semibold transition hover:border-primary/40 hover:bg-muted/50 active:scale-[0.98]"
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
    <div className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card shadow-parcha">
      {items.map((item) => (
        <details key={item.q} className="group px-5 py-4">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 font-medium marker:hidden [&::-webkit-details-marker]:hidden">
            {item.q}
            <span aria-hidden className="shrink-0 text-lg leading-none text-primary transition-transform group-open:rotate-45">+</span>
          </summary>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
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
