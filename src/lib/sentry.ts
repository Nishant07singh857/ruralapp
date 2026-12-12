// Env-gated error reporting (60-day phase, Worker E).
//
// @sentry/nextjs is NOT installed: adding it needs a lockfile change
// (bun.lock) + next.config wrapper + source-map upload credentials, and
// the build must stay green with no vendor keys. This module implements
// the same small interface the app needs (init / captureException /
// captureMessage / scrub) over Sentry's plain HTTP envelope/store API,
// so swapping in the official SDK later is a drop-in behind these names.
//
// Gating: no DSN => complete no-op (no network, no throw). Server DSN:
// SENTRY_DSN (falls back to NEXT_PUBLIC_SENTRY_DSN). Browser DSN:
// NEXT_PUBLIC_SENTRY_DSN. A DSN is a public ingest key, not a secret,
// but it is still per-environment config — set it in the host env.
//
// PII scrubbing: sendDefaultPii is effectively false — we never attach
// user objects, request bodies, cookies, headers, or query strings.
// Error messages / stack frames are scrubbed for emails, phone numbers,
// JWT-looking tokens and long digit runs before anything leaves.

import { log } from '@/lib/logger'

export interface SentryInitOptions {
  dsn?: string
  environment?: string
  release?: string
  /** 0..1 — kept low by default; this reporter sends errors only, no tracing. */
  tracesSampleRate?: number
}

interface ParsedDsn {
  protocol: string
  publicKey: string
  host: string
  projectId: string
}

let serverDsn: ParsedDsn | null = null
let environment: string = process.env.NODE_ENV || 'development'
let release: string | undefined

function parseDsn(dsn: string | undefined): ParsedDsn | null {
  if (!dsn) return null
  try {
    const url = new URL(dsn)
    const projectId = url.pathname.replace(/^\//, '')
    if (!url.username || !projectId) return null
    return { protocol: url.protocol, publicKey: url.username, host: url.host, projectId }
  } catch {
    return null
  }
}

/** Scrub obvious PII/secrets from any string that might be sent to Sentry. */
export function scrubPii(value: string): string {
  return value
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[jwt]')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, '[phone]')
    .replace(/\b\d{12,}\b/g, '[digits]')
    .slice(0, 2000)
}

export function initSentry(options: SentryInitOptions = {}): boolean {
  const dsn =
    options.dsn ||
    (typeof window === 'undefined'
      ? process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
      : process.env.NEXT_PUBLIC_SENTRY_DSN)
  serverDsn = parseDsn(dsn)
  environment = options.environment || process.env.SENTRY_ENVIRONMENT || environment
  release = options.release || process.env.SENTRY_RELEASE || process.env.npm_package_version
  return serverDsn !== null
}

export function isSentryEnabled(): boolean {
  if (serverDsn) return true
  return parseDsn(
    typeof window === 'undefined'
      ? process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
      : process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null
}

async function send(payload: Record<string, unknown>): Promise<void> {
  const dsn = serverDsn ?? parseDsn(
    typeof window === 'undefined'
      ? process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN
      : process.env.NEXT_PUBLIC_SENTRY_DSN,
  )
  if (!dsn) return // no DSN = no-op, by design
  try {
    await fetch(`${dsn.protocol}//${dsn.host}/api/${dsn.projectId}/store/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=ruralapp-light/1.0, sentry_key=${dsn.publicKey}`,
      },
      body: JSON.stringify({
        event_id: crypto.randomUUID().replace(/-/g, ''),
        timestamp: new Date().toISOString(),
        platform: 'javascript',
        environment,
        ...(release ? { release } : {}),
        ...payload,
      }),
      signal: AbortSignal.timeout(3000),
      keepalive: true,
    })
  } catch {
    // Error reporting must never break the request path.
  }
}

/** Capture an exception. Never throws; no-op without a DSN. Extra context must be PHI-free. */
export function captureException(err: unknown, context?: Record<string, string | number | boolean>): void {
  const error = err instanceof Error ? err : new Error(String(err))
  log.error({ msg: 'captureException', errName: error.name, errMessage: scrubPii(error.message), ...(context ?? {}) })
  void send({
    level: 'error',
    exception: {
      values: [{
        type: scrubPii(error.name || 'Error'),
        value: scrubPii(error.message || 'unknown error'),
        stacktrace: error.stack ? { frames: [{ filename: scrubPii(error.stack.split('\n')[1]?.trim() || '') }] } : undefined,
      }],
    },
    tags: context ? Object.fromEntries(Object.entries(context).map(([k, v]) => [k, scrubPii(String(v))])) : undefined,
  })
}

export function captureMessage(message: string, level: 'info' | 'warning' | 'error' = 'info'): void {
  void send({ level, message: { formatted: scrubPii(message) } })
}
