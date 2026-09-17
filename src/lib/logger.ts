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

function emit(level: LogEntry['level'], meta: LogMeta): void {
  const entry: LogEntry = {
    time: new Date().toISOString(),
    level,
    msg: (meta.msg as string) || '',
    ...meta,
  } as LogEntry

  // Drop the redundant `msg` duplicate (it lives at the top level too).
  delete (entry as any).msg
  entry.msg = (meta.msg as string) || ''

  // Normalize Error instances.
  if (meta.err instanceof Error) {
    entry.err = {
      name: meta.err.name,
      message: meta.err.message,
      stack: meta.err.stack,
    }
    delete (entry as any).err
    entry.err = {
      name: meta.err.name,
      message: meta.err.message,
      stack: meta.err.stack,
    }
  } else if (typeof meta.err === 'object' && meta.err !== null) {
    // Already an error-like object — keep as-is but ensure serializable.
    entry.err = (meta.err as any)
  }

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
