// Apply prisma/migrations over Neon WebSocket (443) when TCP 5432 is
// unreachable from Render. Tracks applied migrations in the standard
// _prisma_migrations table with sha256 checksums, so a later normal
// `prisma migrate deploy` (TCP) sees them as already applied.
import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export function migrationDirs(root = 'prisma/migrations') {
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'migration.sql')))
    .map((d) => d.name)
    .sort()
}

export function checksum(sql) {
  return createHash('sha256').update(sql).digest('hex')
}

async function main() {
  const raw = process.env.DIRECT_URL || process.env.DATABASE_URL
  if (!raw) { console.error('DIRECT_URL/DATABASE_URL missing'); process.exit(1) }
  const url = new URL(raw)
  // Preserve channel_binding=require (PG18 SCRAM; deleting it
  // coincided with auth failure for 3 fresh passwords). Strip
  // Prisma-only params the pg-based driver does not understand.
  url.searchParams.delete('pgbouncer')
  url.searchParams.delete('connect_timeout')
  url.searchParams.delete('pool_timeout')
  url.searchParams.delete('connection_limit')
  if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')
  if (!url.searchParams.has('channel_binding')) url.searchParams.set('channel_binding', 'require')

  const { Pool, neonConfig } = await import('@neondatabase/serverless')
  neonConfig.webSocketConstructor = (await import('ws')).default
  // Default pipelineConnect='password' pipelines cleartext password
  // (cleartext auth only); PG18 SCRAM needs real SASL negotiation.
  neonConfig.pipelineConnect = false
  const pool = new Pool({ connectionString: url.toString(), max: 1 })
  const client = await pool.connect()
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      id VARCHAR(36) PRIMARY KEY, checksum VARCHAR(64) NOT NULL,
      finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL,
      logs TEXT, rolled_back_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      applied_steps_count INTEGER NOT NULL DEFAULT 0)`)
    const done = new Set(
      (await client.query('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'))
        .rows.map((r) => r.migration_name),
    )
    for (const name of migrationDirs()) {
      if (done.has(name)) { console.log(`skip ${name} (already applied)`); continue }
      const sql = readFileSync(join('prisma/migrations', name, 'migration.sql'), 'utf8')
      console.log(`apply ${name}`)
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query(
          'INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES ($1,$2,now(),$3,now(),1)',
          [randomUUID(), checksum(sql), name],
        )
        await client.query('COMMIT')
      } catch (e) {
        await client.query('ROLLBACK')
        throw e
      }
    }
    const tables = await client.query(
      "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'")
    console.log(`migrations done, public tables: ${tables.rows[0].n}`)
  } finally {
    client.release()
    await pool.end()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('migrate-neon-ws failed:', e.message); process.exit(1) })
}
