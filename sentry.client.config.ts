// Browser error-reporting init — env-gated, no-op without
// NEXT_PUBLIC_SENTRY_DSN. NOT auto-imported by Next.js without the
// @sentry/nextjs SDK; coordinator/A-worker: import this once from the
// client root (e.g. app-shell) to enable browser capture. Server
// capture already works via src/instrumentation.ts with zero wiring.
// PII: the reporter never sends user data, bodies, cookies or query
// strings, and scrubs messages (src/lib/sentry.ts scrubPii).
import { initSentry, captureException } from './src/lib/sentry'

const enabled = initSentry({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  tracesSampleRate: 0,
})

if (enabled && typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    captureException(event.error || new Error(event.message || 'window error'), { source: 'window.onerror' })
  })
  window.addEventListener('unhandledrejection', (event) => {
    captureException(event.reason instanceof Error ? event.reason : new Error('unhandled rejection'), {
      source: 'unhandledrejection',
    })
  })
}
