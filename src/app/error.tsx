'use client'

import * as React from 'react'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    // Log the error to an error reporting service
    console.error(error)
  }, [error])

  return (
    <div className="flex min-h-[400px] flex-col items-center justify-center p-6 text-center">
      <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
        <h2 className="mb-2 text-xl font-semibold">Something went wrong!</h2>
        <p className="mb-6 text-sm text-muted-foreground">
          An unexpected error occurred in the application.
        </p>
        <button
          onClick={() => reset()}
          className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
        >
          Try again
        </button>
      </div>
    </div>
  )
}
