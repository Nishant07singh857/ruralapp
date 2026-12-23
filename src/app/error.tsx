'use client'

import * as React from 'react'
import Link from 'next/link'
import { useT } from '@/components/app/common/use-t'
import { useAppStore } from '@/store/app-store'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)

  React.useEffect(() => {
    // Log the error to an error reporting service
    console.error(error)
  }, [error])

  return (
    <main id="main-content" tabIndex={-1} className="flex min-h-[400px] flex-col items-center justify-center p-6 text-center outline-none">
      <div className="rounded-card border border-border bg-card p-8 shadow-parcha">
        <h2 className="mb-2 text-xl font-semibold leading-snug">
          {t('error.500.title')}
        </h2>
        <p className="mb-2 max-w-md text-base leading-relaxed text-muted-foreground">
          {t('error.500.message')}
        </p>
        {/* Hindi + English dono dikhein, chahe app ki bhasha koi bhi ho */}
        <p className="mb-6 max-w-md text-sm leading-relaxed text-muted-foreground">
          {lang === 'hi'
            ? 'Something went wrong. Please try again — your data is safe.'
            : 'कुछ गलत हुआ। कृपया पुनः प्रयास करें — आपका data सुरक्षित है।'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            onClick={() => reset()}
            className="inline-flex min-h-12 items-center justify-center rounded-full bg-primary px-6 py-3 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            {t('error.retry')}
          </button>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-input bg-card px-6 py-3 text-base font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {t('error.goHome')}
          </Link>
        </div>
      </div>
    </main>
  )
}
