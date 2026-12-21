// Minimal structured logger (pino-style JSON output to console).
//
// Usage:
//   import { log } from '@/lib/logger'
//   log.info({ msg: 'Order created', orderId: '...' })
//   log.error({ msg: 'DB write failed', err: e, orderId: '...' })
//
// Every line is a single JSON object so it can be ingested by any log
// aggregator (Datadog, Loki, Elasticsearch, GCP Cloud Logging).
//
// The logger is intentionally side-effect free: it never throws and always
// returns void. Use it from server code only.
//
// REDACTION LAYER (audit item 50): defence-in-depth so a careless
// call-site cannot leak secrets into log storage. Keys matching
// password/token/otp/secret/authorization/cookie/api-key/etc are masked
// recursively, and string values are scrubbed for Bearer tokens, JWTs,
// and `key=value` secret pairs. Call-sites must still avoid logging
// secrets deliberately — this is the safety net, not permission.

export interface LogMeta {
  [key: string]: unknown
}

export interface LogEntry {
  time: string
  level: 'info' | 'warn' | 'error'
  msg: string
  requestId?: string
  userId?: string
  role?: string
  route?: string
  method?: string
  status?: number
  latencyMs?: number
  err?: { name: string; message: string; stack?: string }
  [key: string]: unknown
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return JSON.stringify({ unserializable: String(value) })
  }
}

export const REDACTED = '[REDACTED]'

const SECRET_KEY =
  /(pass(word|wd)?|otp|token|secret|authorization|cookie|api[-_]?key|authkey|credential|private[-_]?key|session|jwt|bearer|pin\b|cvv|card[-_]?number)/i

const STRING_SCRUBS: Array<[RegExp, string]> = [
  // Authorization: Bearer xxx / Bearer xxx
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`],
  // JWT (three base64url segments)
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED],
  // key=value / key: value secret pairs (password=..., otp: 123456)
  [
    /\b(password|passwd|otp|token|secret|api[-_]?key|authkey)\s*[:=]\s*[^\s,;]+/gi,
    `$1=${REDACTED}`,
  ],
  // URL credentials postgres://user:pass@host
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+(@)/gi, `$1${REDACTED}$2`],
]

export function scrubLogString(value: string): string {
  let out = value
  for (const [pattern, replacement] of STRING_SCRUBS) {
    out = out.replace(pattern, replacement)
  }
  return out
}

/**
 * Recursively redact a log payload. Depth-capped and cycle-safe; Dates
 * pass through as ISO strings, Errors become {name,message,stack} with
 * scrubbed text. Exported for tests.
 */
export function redactForLog(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'string') return scrubLogString(value)
  if (value === null || typeof value !== 'object') return value
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubLogString(value.message),
      stack: value.stack ? scrubLogString(value.stack) : undefined,
    }
  }
  if (depth >= 6) return '[truncated]'
  if (seen.has(value)) return '[circular]'
  seen.add(value)
  if (Array.isArray(value)) {
    return value.map((item) => redactForLog(item, depth + 1, seen))
  }
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    out[key] = SECRET_KEY.test(key) ? REDACTED : redactForLog(v, depth + 1, seen)
  }
  return out
}

function emit(level: LogEntry['level'], meta: LogMeta): void {
  // Redaction layer: mask secret keys + scrub secret-shaped strings in
  // the whole payload (including msg and err) before anything is emitted.
  const safeMeta = redactForLog(meta) as LogMeta
  const entry: LogEntry = {
    time: new Date().toISOString(),
    level,
    msg: (safeMeta.msg as string) || '',
    ...safeMeta,
  } as LogEntry
  entry.msg = (safeMeta.msg as string) || ''

  const line = safeStringify(entry)
  if (level === 'error') {
    console.error(line)
  } else if (level === 'warn') {
    console.warn(line)
  } else {
    console.log(line)
  }
}

export const log = {
  info(meta: LogMeta): void {
    emit('info', meta)
  },
  warn(meta: LogMeta): void {
    emit('warn', meta)
  },
  error(meta: LogMeta): void {
    emit('error', meta)
  },
}

export default log
