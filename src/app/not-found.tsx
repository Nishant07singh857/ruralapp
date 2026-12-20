import type { Metadata } from 'next'
import Link from 'next/link'
import { HeartPulse } from 'lucide-react'

export const metadata: Metadata = {
  title: 'Page नहीं मिला · Page not found',
  robots: { index: false, follow: false },
}

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4 text-center text-foreground">
      <span className="flex h-12 w-12 items-center justify-center rounded-sheet bg-primary text-primary-foreground">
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
          href="/app/medicines"
          className="inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-6 py-3 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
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
