// Server error-reporting init — env-gated, no-op without SENTRY_DSN.
// Uses the lightweight reporter in src/lib/sentry.ts (@sentry/nextjs is
// not installed; see that file for why and how to swap the SDK in).
// Imported from src/instrumentation.ts register().
import { initSentry } from './src/lib/sentry'

initSentry({
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  tracesSampleRate: 0, // errors only; no performance tracing, no PII
})
