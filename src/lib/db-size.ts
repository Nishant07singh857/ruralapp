// Database size vs limit (audit item 57 — pehle kahin dikhta hi nahi tha).
//
// Size comes from Postgres itself (pg_database_size + per-table
// pg_total_relation_size). The LIMIT is not knowable from inside the DB
// (Neon/Render plan quota lives in their dashboard), so it is read from
// env DB_SIZE_LIMIT_MB / DB_SIZE_LIMIT_BYTES and reported as honest
// `null` ("unknown") when unset — never a guessed plan number.
// Any query failure also yields status 'unknown', never a fake 0.

export interface DbSizeReport {
  status: 'ok' | 'unknown'
  sizeBytes: number | null
  sizeMb: number | null
  limitBytes: number | null
  limitMb: number | null
  /** size/limit %, null when either side is unknown. */
  usedPct: number | null
  topTables: Array<{ table: string; sizeBytes: number; sizeMb: number }>
}

export function dbSizeLimitBytes(env: NodeJS.ProcessEnv = process.env): number | null {
  const bytes = Number(env.DB_SIZE_LIMIT_BYTES)
  if (Number.isFinite(bytes) && bytes > 0) return Math.trunc(bytes)
  const mb = Number(env.DB_SIZE_LIMIT_MB)
  if (Number.isFinite(mb) && mb > 0) return Math.trunc(mb * 1024 * 1024)
  return null
}

const toMb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 100) / 100

/** Pure shaping of raw query rows; exported for tests. */
export function shapeDbSize(
  sizeBytesRaw: unknown,
  tableRows: Array<{ table: string; sizeBytes: unknown }>,
  limitBytes: number | null,
): DbSizeReport {
  const sizeBytes =
    sizeBytesRaw === null || sizeBytesRaw === undefined ? null : Number(sizeBytesRaw)
  if (sizeBytes === null || !Number.isFinite(sizeBytes)) {
    return {
      status: 'unknown',
      sizeBytes: null,
      sizeMb: null,
      limitBytes,
      limitMb: limitBytes === null ? null : toMb(limitBytes),
      usedPct: null,
      topTables: [],
    }
  }
  return {
    status: 'ok',
    sizeBytes,
    sizeMb: toMb(sizeBytes),
    limitBytes,
    limitMb: limitBytes === null ? null : toMb(limitBytes),
    usedPct:
      limitBytes === null
        ? null
        : Math.round((sizeBytes / limitBytes) * 1000) / 10,
    topTables: tableRows
      .map((r) => ({ table: r.table, sizeBytes: Number(r.sizeBytes) || 0 }))
      .map((r) => ({ ...r, sizeMb: toMb(r.sizeBytes) })),
  }
}

export async function getDbSize(): Promise<DbSizeReport> {
  const limitBytes = dbSizeLimitBytes()
  try {
    const { db } = await import('@/lib/db')
    const [sizeRows, tableRows] = await Promise.all([
      db.$queryRaw<Array<{ sizeBytes: bigint }>>`
        SELECT pg_database_size(current_database()) AS "sizeBytes"`,
      db.$queryRaw<Array<{ table: string; sizeBytes: bigint }>>`
        SELECT relname AS "table",
               pg_total_relation_size(oid) AS "sizeBytes"
        FROM pg_class
        WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
        ORDER BY pg_total_relation_size(oid) DESC
        LIMIT 10`,
    ])
    return shapeDbSize(sizeRows[0]?.sizeBytes, tableRows, limitBytes)
  } catch {
    return shapeDbSize(null, [], limitBytes)
  }
}
