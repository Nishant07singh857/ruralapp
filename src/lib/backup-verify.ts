// Pure backup-verification logic (180-day partition E, DR).
//
// scripts/backup-verify.sh does the filesystem/pg_restore work on the host
// that holds the dumps and POSTs its findings to
// POST /api/v1/system/backup-verify (CRON_SECRET-gated), which evaluates
// them with `evaluateBackupReport` here. Keeping the verdict logic pure
// makes it unit-testable without a database, a dump file, or pg tools.
//
// Honesty rule: this verifies that a dump EXISTS, is FRESH, is non-trivial
// in size, parses as a pg_dump archive, and (when the script ran a scratch
// restore) restored cleanly. It does NOT prove production PITR works —
// only a real restore drill does (docs/DR_GAME_DAY.md).

export interface BackupReport {
  /** Dump file name (basename only; never a path with host details). */
  file: string
  sizeBytes: number
  /** ISO timestamp of when the dump finished. */
  completedAt: string
  /** `pg_restore --list` succeeded on the dump. */
  archiveListOk: boolean
  /** Number of TABLE DATA / TABLE entries seen in the archive listing. */
  tableCount: number
  /** sha256 sidecar present and matched, when the script checked it. */
  checksumOk?: boolean
  /** Scratch-database restore drill result, when the script ran one. */
  scratchRestoreOk?: boolean
}

export interface BackupVerdict {
  ok: boolean
  ageHours: number | null
  problems: string[]
  warnings: string[]
}

export interface BackupThresholds {
  /** Daily backup + slack. Older than this = the schedule is broken. */
  maxAgeHours: number
  /** A real dump of this schema is never a few KB; tiny = truncated/empty. */
  minSizeBytes: number
  /** Baseline schema has 65 tables; far fewer = wrong/partial database. */
  minTables: number
}

export const DEFAULT_BACKUP_THRESHOLDS: BackupThresholds = {
  maxAgeHours: 26,
  minSizeBytes: 10_000,
  minTables: 50,
}

export function evaluateBackupReport(
  report: BackupReport,
  now: Date = new Date(),
  thresholds: BackupThresholds = DEFAULT_BACKUP_THRESHOLDS
): BackupVerdict {
  const problems: string[] = []
  const warnings: string[] = []

  const completed = Date.parse(report.completedAt)
  let ageHours: number | null = null
  if (Number.isNaN(completed)) {
    problems.push('completedAt is not a valid timestamp')
  } else {
    ageHours = (now.getTime() - completed) / 3_600_000
    if (ageHours < -1) problems.push('completedAt is in the future (clock skew or forged report)')
    if (ageHours > thresholds.maxAgeHours) {
      problems.push(
        `latest verified backup is ${ageHours.toFixed(1)}h old (limit ${thresholds.maxAgeHours}h) — backup schedule may be broken`
      )
    }
  }

  if (!Number.isFinite(report.sizeBytes) || report.sizeBytes < thresholds.minSizeBytes) {
    problems.push(
      `dump size ${report.sizeBytes} bytes is below the ${thresholds.minSizeBytes}-byte floor (truncated or empty dump?)`
    )
  }
  if (!report.archiveListOk) {
    problems.push('pg_restore --list failed — dump is not a readable pg_dump archive')
  }
  if (!Number.isFinite(report.tableCount) || report.tableCount < thresholds.minTables) {
    problems.push(
      `archive lists ${report.tableCount} tables (expected at least ${thresholds.minTables}) — wrong or partial database?`
    )
  }
  if (report.checksumOk === false) {
    problems.push('sha256 sidecar mismatch — dump corrupted or tampered after backup')
  } else if (report.checksumOk === undefined) {
    warnings.push('no checksum sidecar was verified')
  }
  if (report.scratchRestoreOk === false) {
    problems.push('scratch-database restore drill FAILED')
  } else if (report.scratchRestoreOk === undefined) {
    warnings.push('no scratch restore drill in this report (archive listing only)')
  }

  return { ok: problems.length === 0, ageHours, problems, warnings }
}

/**
 * Count table entries in `pg_restore --list` output. Lines look like:
 *   123; 1259 16384 TABLE public "User" rural
 *   456; 0 16385 TABLE DATA public "User" rural
 * Pure string logic so the script and tests share one definition.
 */
export function countTablesInArchiveListing(listing: string): number {
  let count = 0
  for (const line of listing.split('\n')) {
    if (/;\s+\d+\s+\d+\s+TABLE( DATA)?\s/.test(line)) count += 1
  }
  return count
}

/** Validate an untrusted JSON payload into a BackupReport, or explain why not. */
export function parseBackupReport(input: unknown): BackupReport | { error: string } {
  if (typeof input !== 'object' || input === null) return { error: 'body must be a JSON object' }
  const r = input as Record<string, unknown>
  if (typeof r.file !== 'string' || !r.file || r.file.includes('/') || r.file.includes('\\')) {
    return { error: 'file must be a non-empty basename' }
  }
  if (typeof r.sizeBytes !== 'number' || typeof r.completedAt !== 'string') {
    return { error: 'sizeBytes (number) and completedAt (ISO string) are required' }
  }
  if (typeof r.archiveListOk !== 'boolean' || typeof r.tableCount !== 'number') {
    return { error: 'archiveListOk (boolean) and tableCount (number) are required' }
  }
  const report: BackupReport = {
    file: r.file,
    sizeBytes: r.sizeBytes,
    completedAt: r.completedAt,
    archiveListOk: r.archiveListOk,
    tableCount: r.tableCount,
  }
  if (typeof r.checksumOk === 'boolean') report.checksumOk = r.checksumOk
  if (typeof r.scratchRestoreOk === 'boolean') report.scratchRestoreOk = r.scratchRestoreOk
  return report
}
