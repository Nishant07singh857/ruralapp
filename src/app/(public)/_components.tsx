// Shared chrome for the public (indexable) pages. Website, not app shell:
// no bottom nav, floating mic, sticky CTA or other bottom widget here.
// Server components only —
// these pages must render fast on low-end phones and be fully crawlable
// without JavaScript. English-default copy; no invented stats, prices,
// testimonials or availability claims anywhere on public pages.
import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { PublicFooter, PublicHeader } from './public-chrome'
export { PublicFooter, PublicHeader }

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
    // No hreflang alternates: there are no locale URLs yet (Hindi swaps
    // in client-side on the same URL), and hreflang pointing en/hi at
    // one identical URL would be a false signal. When /hi routes exist,
    // add alternates.languages here (audit D-15). OG alternateLocale is
    // the honest subset: the same page does render in Hindi.
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: 'Swasth',
      locale: 'en_IN',
      alternateLocale: ['hi_IN'],
      title: `${title} | Swasth`,
      description,
      url: path,
      // Explicit images: child openGraph replaces the root layout's
      // under Next's shallow merge, so omitting this dropped the
      // 1200x630 share image on every public page (audit D-14).
      images: [
        {
          url: '/og-image.png',
          width: 1200,
          height: 630,
          alt: 'Swasth — medicine, verified pharmacy, doctor and lab for villages and small towns',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | Swasth`,
      description,
      images: ['/og-image.png'],
    },
    robots: { index: true, follow: true },
  }
}

/** Chrome (header/main/footer) is mounted once by (public)/layout.tsx
 *  so it persists across public navigations; pages keep wrapping in
 *  PublicShell for a stable call-site API. */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

export function CtaRow({
  primary,
  secondary,
  loginNote,
  tone = 'light',
}: {
  primary: { href: string; label: string }
  secondary?: { href: string; label: string }
  /** Shown when a CTA leads into the app, so the login wall is no surprise. */
  loginNote?: string
  /** 'dark' on forest panels: lime primary, outline secondary. */
  tone?: 'light' | 'dark'
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Link
        href={primary.href}
        prefetch={false}
        className={`group pressable inline-flex min-h-14 items-center gap-2 rounded-full py-1.5 pe-1.5 ps-6 text-base font-bold shadow-[0_16px_32px_-20px_rgba(11,59,54,0.65)] outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 ${tone === 'dark' ? 'bg-sw-lime text-sw-forest hover:bg-sw-mint' : 'bg-sw-forest text-white hover:bg-sw-forest-deep'}`}
      >
        {primary.label}
        <span aria-hidden className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-200 ease-out group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 ${tone === 'dark' ? 'bg-sw-forest text-sw-lime' : 'bg-sw-lime text-sw-forest'}`}><ArrowRight className="h-5 w-5 rtl:-scale-x-100" /></span>
      </Link>
      {secondary ? (
        <Link
          href={secondary.href}
          prefetch={false}
          className={`pressable inline-flex min-h-14 items-center rounded-full border px-6 py-3 text-base font-bold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${tone === 'dark' ? 'border-white/35 text-white hover:bg-white/10' : 'border-sw-hairline bg-sw-card text-sw-forest hover:border-sw-olive/50 hover:bg-sw-sage'}`}
        >
          {secondary.label}
        </Link>
      ) : null}
      {loginNote ? <span className={`text-sm font-semibold ${tone === 'dark' ? 'text-sw-cream/85' : 'text-sw-muted'}`}>{loginNote}</span> : null}
    </div>
  )
}

export interface FaqItem {
  q: string
  a: string
}

export function FaqList({ items }: { items: FaqItem[] }) {
  // Exclusive accordion: a shared `name` makes the browser close the
  // previously open item when another opens (single-open FAQ).
  const group = `faq-${items.length}-${(items[0]?.q ?? '').length}-${(items[0]?.q ?? '').charCodeAt(0) || 0}`
  return (
    <div className="space-y-3">
      {items.map((item, i) => (
        <details
          key={item.q}
          name={group}
          className="group overflow-hidden rounded-card border border-sw-hairline bg-sw-card transition-colors duration-200 ease-out open:border-sw-olive/40 open:bg-sw-sage/70 dark:open:bg-white/10"
        >
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3.5 px-5 py-3 text-base font-semibold leading-snug text-sw-forest outline-none marker:hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-sw-olive/50 sm:px-6 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="hidden shrink-0 text-sm font-extrabold tabular-nums tracking-[0.14em] text-sw-forest min-[430px]:block">
              {String(i + 1).padStart(2, '0')}
            </span>
            <span className="min-w-0 flex-1">{item.q}</span>
            <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sw-mint text-xl leading-none text-sw-forest transition duration-300 ease-out group-open:rotate-45 group-open:bg-sw-forest group-open:text-sw-lime">+</span>
          </summary>
          <p className="mx-5 border-t border-sw-hairline/80 pb-5 pt-4 text-base leading-relaxed text-sw-muted motion-safe:animate-[slide-up-fade_0.25s_ease-out] sm:mx-6">{item.a}</p>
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

export function faqJsonLd(
  items: FaqItem[],
  inLanguage = 'en-IN',
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
}
