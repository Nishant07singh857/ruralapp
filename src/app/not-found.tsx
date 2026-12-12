import type { Metadata } from 'next'
import Link from 'next/link'
import { HeartPulse } from 'lucide-react'

export const metadata: Metadata = {
  title: 'Page नहीं मिला',
  robots: { index: false, follow: false },
}

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center text-foreground">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
        <HeartPulse className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="text-2xl font-bold tracking-tight">यह page नहीं मिला</h1>
      <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
        हो सकता है link पुराना हो या पता गलत लिखा गया हो। नीचे से दवा खोजें, app खोलें या मदद देखें।
      </p>
      <nav aria-label="Not found" className="flex flex-wrap justify-center gap-3">
        <Link
          href="/app/medicines"
          className="rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          दवा खोजें
        </Link>
        <Link href="/" className="rounded-lg border border-border px-5 py-3 text-sm font-semibold hover:bg-muted">
          Home page
        </Link>
        <Link href="/help" className="rounded-lg border border-border px-5 py-3 text-sm font-semibold hover:bg-muted">
          मदद
        </Link>
      </nav>
    </main>
  )
}
