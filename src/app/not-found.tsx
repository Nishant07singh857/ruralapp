import type { Metadata } from 'next'
import Link from 'next/link'
import { HeartPulse } from 'lucide-react'

export const metadata: Metadata = {
  title: 'Page नहीं मिला · Page not found',
  robots: { index: false, follow: false },
}

export default function NotFound() {
  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-sw-cream px-4 text-center text-sw-ink">
      <span className="flex h-12 w-12 items-center justify-center rounded-sheet bg-sw-forest text-sw-lime">
        <HeartPulse className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="text-2xl font-bold leading-snug tracking-tight">
        यह page नहीं मिला
      </h1>
      <p className="max-w-md text-base leading-relaxed text-muted-foreground">
        हो सकता है link पुराना हो या पता गलत लिखा गया हो। नीचे से दवा खोजें,
        app खोलें या मदद देखें।
      </p>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        This page was not found — the link may be old or the address mistyped.
        Search medicines, open the app, or get help below.
      </p>
      <nav aria-label="Not found" className="flex flex-wrap justify-center gap-3">
        <Link
          href="/medicines"
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-sw-forest px-6 py-3 text-base font-semibold text-sw-cream transition-colors hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
        >
          दवा खोजें · Search medicines
        </Link>
        <Link
          href="/"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-input bg-card px-6 py-3 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          Home page
        </Link>
        <Link
          href="/help"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-input bg-card px-6 py-3 text-base font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          मदद · Help
        </Link>
      </nav>
    </main>
  )
}
