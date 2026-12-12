// Next.js instrumentation hook (src/ layout => src/instrumentation.ts).
// Initialises env-gated error reporting on server boot and forwards
// unhandled request errors to it. No SENTRY_DSN => no-op, no network.
import { captureException, initSentry } from '@/lib/sentry'

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    initSentry({
      dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
      tracesSampleRate: 0,
    })
  }
}

export async function onRequestError(
  err: unknown,
  request: { path?: string; method?: string },
  context: { routePath?: string; routerKind?: string },
) {
  // Route path only — never the query string, headers or body (PHI risk).
  captureException(err, {
    source: 'onRequestError',
    route: context?.routePath || 'unknown',
    method: request?.method || 'unknown',
  })
}
