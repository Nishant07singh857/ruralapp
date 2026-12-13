// Shared chrome for the public (indexable) pages. Server components only —
// these pages must render fast on low-end phones and be fully crawlable
// without JavaScript. Hindi-first copy; no invented stats, prices,
// testimonials or availability claims anywhere on public pages.
import type { Metadata } from 'next'
import Link from 'next/link'
import { HeartPulse, Phone } from 'lucide-react'
import { TopToggles } from '@/components/app/common/top-toggles'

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
      locale: 'hi_IN',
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

const NAV = [
  { href: '/medicines', label: 'दवा खोजें' },
  { href: '/pharmacies', label: 'Pharmacy' },
  { href: '/doctors', label: 'Doctor' },
  { href: '/help', label: 'मदद' },
]

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-10 border-b border-border/60 bg-background">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Swasth — home">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <HeartPulse className="h-5 w-5" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block font-semibold tracking-tight">Swasth</span>
            <span className="block text-xs text-muted-foreground">दवा खोज और फार्मेसी नेटवर्क</span>
          </span>
        </Link>
        <TopToggles />
        <nav aria-label="Public" className="flex items-center gap-1 sm:gap-2">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="hidden rounded-md px-2.5 py-2 text-sm text-foreground/80 hover:bg-muted hover:text-foreground sm:block"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/login"
            className="rounded-md px-3 py-2 text-sm font-medium text-primary hover:bg-primary/10"
          >
            Login
          </Link>
          <Link
            href="/app"
            className="rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            App खोलें
          </Link>
        </nav>
      </div>
      <nav aria-label="Public mobile" className="flex gap-1 overflow-x-auto px-4 pb-2 sm:hidden">
        {NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs text-foreground/80"
          >
            {item.label}
          </Link>
        ))}
      </nav>
    </header>
  )
}

export function PublicFooter() {
  return (
    <footer className="border-t border-border/60 bg-muted/30">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <HeartPulse className="h-4 w-4" aria-hidden />
            </span>
            <span className="font-semibold">Swasth</span>
          </div>
          <p className="text-sm text-muted-foreground">
            गाँव और छोटे शहरों के लिए दवा खोज, verified pharmacy नेटवर्क, doctor appointment और lab test — एक ही जगह।
          </p>
          <p className="text-sm">
            आपातकाल में{' '}
            <a href="tel:112" className="inline-flex items-center gap-1 font-medium text-destructive hover:underline">
              <Phone className="h-3.5 w-3.5" aria-hidden /> 112
            </a>{' '}
            पर कॉल करें। Swasth आपातकालीन सेवा नहीं है।
          </p>
        </div>
        <nav aria-label="Services" className="space-y-2 text-sm">
          <h2 className="font-semibold">सेवाएँ</h2>
          <ul className="space-y-1.5 text-muted-foreground">
            <li><Link className="hover:text-foreground hover:underline" href="/medicines">दवा खोजें</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/pharmacies">Pharmacy नेटवर्क</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/doctors">Doctor और lab</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/help">मदद और सवाल-जवाब</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/accessibility">सुगम्यता (Accessibility)</Link></li>
          </ul>
        </nav>
        <nav aria-label="Partners and legal" className="space-y-2 text-sm">
          <h2 className="font-semibold">Partner और नियम</h2>
          <ul className="space-y-1.5 text-muted-foreground">
            <li><Link className="hover:text-foreground hover:underline" href="/pharmacy-register">Pharmacy register करें</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/login">Login / नया account</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/privacy">Privacy Policy</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/terms">Terms of Service</Link></li>
            <li><Link className="hover:text-foreground hover:underline" href="/legal/refund">Refund Policy</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground">
        Swasth · भारत के ग्रामीण इलाकों के लिए बनाया गया
      </div>
    </footer>
  )
}

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <PublicHeader />
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <PublicFooter />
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
        className="rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
      >
        {primary.label}
      </Link>
      {secondary ? (
        <Link
          href={secondary.href}
          className="rounded-lg border border-border bg-background px-5 py-3 text-sm font-semibold hover:bg-muted"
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
    <div className="divide-y divide-border/60 rounded-xl border border-border/60 bg-background">
      {items.map((item) => (
        <details key={item.q} className="group px-5 py-4">
          <summary className="cursor-pointer list-none font-medium marker:hidden [&::-webkit-details-marker]:hidden">
            {item.q}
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
