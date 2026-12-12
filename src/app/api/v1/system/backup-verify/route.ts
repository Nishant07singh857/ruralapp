import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { ok } from '@/lib/api'
import { evaluateBackupReport, parseBackupReport } from '@/lib/backup-verify'

export const runtime = 'nodejs'

// POST /api/v1/system/backup-verify — backup-verification report intake.
//
// The host that holds the dumps runs scripts/backup-verify.sh (daily, after
// db-backup.sh) and POSTs its findings here with header `x-cron-secret`
// matching CRON_SECRET — same pattern as /system/cleanup. Fails closed
// when CRON_SECRET is unset. The verdict logic is pure
// (src/lib/backup-verify.ts, unit-tested).
//
// This endpoint stores NOTHING (no schema in this partition): it logs a
// structured verdict and, when the verdict is not ok and ALERT_WEBHOOK_URL
// is configured, fires one alert POST. A missing daily report is itself a
// signal — the external monitor should alert if no "backup-verify ok" log
// line appears in 26h (docs/DR_RUNBOOK.md). It never receives dump
// contents, paths, or connection strings: basename + metadata only.

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

export async function GET() {
  return NextResponse.json(
    { error: 'Method Not Allowed' },
    { status: 405, headers: { Allow: 'POST' } }
  )
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    console.error('[backup-verify] CRON_SECRET is not configured; refusing report')
    return NextResponse.json({ error: 'Backup verification not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = parseBackupReport(body)
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400 })
  }

  const verdict = evaluateBackupReport(parsed)
  // Structured single-line log for the log sink / dead-man's-switch monitor.
  console.log(
    JSON.stringify({
      event: 'backup-verify',
      ok: verdict.ok,
      file: parsed.file,
      ageHours: verdict.ageHours === null ? null : Number(verdict.ageHours.toFixed(2)),
      sizeBytes: parsed.sizeBytes,
      tableCount: parsed.tableCount,
      problems: verdict.problems,
      warnings: verdict.warnings,
    })
  )

  if (!verdict.ok && process.env.ALERT_WEBHOOK_URL) {
    try {
      await fetch(process.env.ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `[ruralapp] BACKUP VERIFICATION FAILED (${parsed.file}): ${verdict.problems.join('; ')}`,
        }),
        signal: AbortSignal.timeout(5_000),
      })
    } catch {
      console.error('[backup-verify] alert webhook delivery failed')
    }
  }

  // 200 even when not ok: the report was received and evaluated; the
  // verdict is in the body + alert. Non-2xx is reserved for auth/config/
  // malformed reports so cron retry logic stays meaningful.
  return ok({ verdict })
}
