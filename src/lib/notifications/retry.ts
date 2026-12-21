// Retry policy for notification sends (audit item 60): exponential
// backoff with jitter, and an honest retryable/non-retryable split.
//
// Retryable: network/timeout, provider 5xx, 429 rate-limit — the message
// may succeed later, so it goes to the durable outbox (outbox.ts).
// NOT retryable: provider not configured (keys missing — retrying cannot
// fix env), invalid recipient, provider 4xx rejection, consent/opt-out
// refusal. Those fail immediately and are never queued or claimed sent.

export const RETRY_BASE_MS = 30_000 // first retry after ~30s
export const RETRY_MAX_MS = 6 * 60 * 60 * 1000 // cap: 6h between attempts
export const RETRY_MAX_ATTEMPTS = 5

/**
 * Delay before attempt `attempt + 1` (attempt is 1-based count of the
 * failure just seen). Exponential: 30s, 1m, 2m, 4m... capped at 6h,
 * ±20% jitter so a provider outage does not retry in lockstep.
 * `random` injectable for tests.
 */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const exp = RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1)
  const capped = Math.min(exp, RETRY_MAX_MS)
  const jitter = capped * 0.2 * (random() * 2 - 1)
  return Math.max(1_000, Math.round(capped + jitter))
}

export function nextAttemptAt(attempt: number, now: Date = new Date(), random?: () => number): Date {
  return new Date(now.getTime() + backoffMs(attempt, random))
}

interface ErrorLike {
  name?: string
  code?: string
  status?: number
  message?: string
}

/** Pure classification; see header for the contract. */
export function isRetryableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as ErrorLike
  // Config/consent problems never heal by retrying.
  if (e.name === 'MessagingNotConfigured' || e.name === 'EmailNotConfigured') return false
  if (e.code === 'MESSAGING_NOT_CONFIGURED') return false
  const msg = (e.message || '').toLowerCase()
  if (
    msg.includes('not configured') ||
    msg.includes('invalid indian mobile') ||
    msg.includes('marketing_consent_missing') ||
    msg.includes('marketing_opted_out') ||
    msg.includes('unregistered') ||
    msg.includes('invalid registration')
  ) {
    return false
  }
  if (typeof e.status === 'number') {
    return e.status === 429 || e.status >= 500
  }
  // Provider HTTP status embedded in the message ("HTTP 503").
  const http = msg.match(/http (\d{3})/)
  if (http) {
    const status = Number(http[1])
    return status === 429 || status >= 500
  }
  // Network/timeout shapes from fetch + provider wrappers.
  if (
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('socket') ||
    e.name === 'AbortError' ||
    e.name === 'TimeoutError'
  ) {
    return true
  }
  // Delivery errors with no status (provider accepted-then-rejected body
  // checks, SMTP failures) get the benefit of the doubt: queue them.
  if (e.name === 'MessagingDeliveryError' || e.name === 'EmailDeliveryError') return true
  return false
}

/**
 * In-process retry with backoff — for sends whose payload must never be
 * persisted (OTP codes, reset links). Short schedule (seconds, not the
 * outbox minutes): the caller is usually waiting on the result.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: {
    attempts?: number
    baseMs?: number
    sleep?: (ms: number) => Promise<void>
    random?: () => number
  } = {},
): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? 3)
  const baseMs = opts.baseMs ?? 1_000
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt)
    } catch (err) {
      lastError = err
      if (attempt === attempts || !isRetryableError(err)) throw err
      const delay = Math.min(baseMs * 2 ** (attempt - 1), 30_000)
      const jitter = delay * 0.2 * ((opts.random ?? Math.random)() * 2 - 1)
      await sleep(Math.max(0, Math.round(delay + jitter)))
    }
  }
  throw lastError
}
