// Apply prisma/migrations over Neon WebSocket (443) when TCP 5432 is
// unreachable from Render. Tracks applied migrations in the standard
// _prisma_migrations table with sha256 checksums, so a later normal
// `prisma migrate deploy` (TCP) sees them as already applied.
//
// Auth debug (PR10 still failed password auth with 3 fresh passwords):
// @neondatabase/serverless 1.2.2 SCRAM is hardcoded no-channel-binding
// (gs2 "n,,", c=biws) and pg's URL parser ignores channel_binding, so
// that param cannot fix/break WS auth. Remaining suspects: mangled
// password in env copy (quotes/space/encoding), Neon proxy endpoint
// routing without SNI (needs options=endpoint=<id> startup param),
// cleartext-vs-SCRAM pipeline mode, pooled-vs-direct host. So: log
// redacted diagnostics and try variants sequentially; last resort is
// Neon HTTP (auth handled server-side) with per-migration transactions.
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

// Trim whitespace + one layer of surrounding quotes (Render env paste).
export function cleanRaw(raw) {
  if (!raw) return raw
  let s = raw.trim()
  if (s.length > 1 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'")))
    s = s.slice(1, -1).trim()
  return s
}

export function endpointId(hostname) {
  const first = hostname.split('.')[0] || ''
  return first.replace(/-pooler$/, '')
}

// Redacted diagnostics: never log the password itself.
export function diag(raw) {
  const url = new URL(cleanRaw(raw))
  const pw = decodeURIComponent(url.password || '')
  return {
    host: url.hostname,
    user: decodeURIComponent(url.username || ''),
    db: decodeURIComponent(url.pathname.replace(/^\//, '')),
    endpoint: endpointId(url.hostname),
    pwLen: pw.length,
    pwSha8: createHash('sha256').update(pw).digest('hex').slice(0, 8),
    pwSpecial: [...new Set(pw.replace(/[A-Za-z0-9_]/g, '').split(''))].join('') || 'none',
    pwEncodedInUrl: url.password !== pw,
    params: [...url.searchParams.keys()].join(',') || 'none',
    rawHadSpaceOrQuote: raw !== cleanRaw(raw),
  }
}

function variantUrl(raw, { channelBinding, endpointOption }) {
  const url = new URL(cleanRaw(raw))
  for (const k of ['pgbouncer', 'connect_timeout', 'pool_timeout', 'connection_limit'])
    url.searchParams.delete(k)
  if (!url.searchParams.has('sslmode')) url.searchParams.set('sslmode', 'require')
  if (channelBinding) url.searchParams.set('channel_binding', 'require')
  else url.searchParams.delete('channel_binding')
  if (endpointOption && !url.searchParams.has('options'))
    url.searchParams.set('options', `endpoint=${endpointId(url.hostname)}`)
  if (!endpointOption) url.searchParams.delete('options')
  return url.toString()
}

// Ordered connection variants. `config` is passed to Pool; discrete
// params bypass URL parsing entirely (encoding-mangle proof).
export function buildVariants(directRaw, pooledRaw) {
  const variants = [
    { name: 'ws-scram-endpoint-option', pipeline: false,
      config: { connectionString: variantUrl(directRaw, { channelBinding: false, endpointOption: true }) } },
    { name: 'ws-scram-cb-endpoint-option', pipeline: false,
      config: { connectionString: variantUrl(directRaw, { channelBinding: true, endpointOption: true }) } },
    { name: 'ws-scram-plain', pipeline: false,
      config: { connectionString: variantUrl(directRaw, { channelBinding: false, endpointOption: false }) } },
  ]
  const u = new URL(cleanRaw(directRaw))
  variants.push({
    name: 'ws-scram-discrete-params', pipeline: false,
    config: {
      host: u.hostname,
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, '')),
      options: `endpoint=${endpointId(u.hostname)}`,
    },
  })
  variants.push({
    name: 'ws-cleartext-pipeline-endpoint-option', pipeline: 'password',
    config: { connectionString: variantUrl(directRaw, { channelBinding: false, endpointOption: true }) },
  })
  if (pooledRaw && cleanRaw(pooledRaw) !== cleanRaw(directRaw)) {
    variants.push({
      name: 'ws-scram-pooled-host-endpoint-option', pipeline: false,
      config: { connectionString: variantUrl(pooledRaw, { channelBinding: false, endpointOption: true }) },
    })
  }
  return variants
}

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
  id VARCHAR(36) PRIMARY KEY, checksum VARCHAR(64) NOT NULL,
  finished_at TIMESTAMPTZ, migration_name VARCHAR(255) NOT NULL,
  logs TEXT, rolled_back_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_steps_count INTEGER NOT NULL DEFAULT 0)`
const SELECT_DONE = 'SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL'
const INSERT_DONE = 'INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, started_at, applied_steps_count) VALUES ($1,$2,now(),$3,now(),1)'
const COUNT_TABLES = "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'"

async function migrateViaClient(client) {
  await client.query(CREATE_TABLE)
  const done = new Set((await client.query(SELECT_DONE)).rows.map((r) => r.migration_name))
  for (const name of migrationDirs()) {
    if (done.has(name)) { console.log(`skip ${name} (already applied)`); continue }
    const sql = readFileSync(join('prisma/migrations', name, 'migration.sql'), 'utf8')
    console.log(`apply ${name}`)
    await client.query('BEGIN')
    try {
      await client.query(sql)
      await client.query(INSERT_DONE, [randomUUID(), checksum(sql), name])
      await client.query('COMMIT')
    } catch (e) { await client.query('ROLLBACK'); throw e }
  }
  const tables = await client.query(COUNT_TABLES)
  console.log(`migrations done, public tables: ${tables.rows[0].n}`)
}

// Neon HTTP: auth server-side, no SCRAM/pipeline/SNI on our side.
// Each migration + its tracking row in one HTTP transaction.
async function migrateViaHttp(neon, raw) {
  const sql = neon(variantUrl(raw, { channelBinding: false, endpointOption: false }))
  await sql.query(CREATE_TABLE)
  const done = new Set((await sql.query(SELECT_DONE)).map((r) => r.migration_name))
  for (const name of migrationDirs()) {
    if (done.has(name)) { console.log(`skip ${name} (already applied)`); continue }
    const mig = readFileSync(join('prisma/migrations', name, 'migration.sql'), 'utf8')
    console.log(`apply ${name} (http)`)
    await sql.transaction([sql.query(mig), sql.query(INSERT_DONE, [randomUUID(), checksum(mig), name])])
  }
  const tables = await sql.query(COUNT_TABLES)
  console.log(`migrations done (http), public tables: ${tables[0].n}`)
}

async function main() {
  const directRaw = process.env.DIRECT_URL || process.env.DATABASE_URL
  if (!directRaw) { console.error('DIRECT_URL/DATABASE_URL missing'); process.exit(1) }
  const pooledRaw = process.env.NEON_POOLED_URL || process.env.DATABASE_URL
  console.log('[diag] direct', JSON.stringify(diag(directRaw)))
  if (pooledRaw && cleanRaw(pooledRaw) !== cleanRaw(directRaw))
    console.log('[diag] pooled', JSON.stringify(diag(pooledRaw)))

  const { Pool, neonConfig, neon } = await import('@neondatabase/serverless')
  neonConfig.webSocketConstructor = (await import('ws')).default

  const errors = []
  for (const v of buildVariants(directRaw, pooledRaw)) {
    neonConfig.pipelineConnect = v.pipeline
    const pool = new Pool({ ...v.config, max: 1, connectionTimeoutMillis: 15000 })
    try {
      const client = await pool.connect()
      console.log(`[variant] ${v.name}: CONNECTED`)
      try { await migrateViaClient(client) } finally { client.release() }
      await pool.end()
      return
    } catch (e) {
      console.error(`[variant] ${v.name}: failed: ${e.message} (code=${e.code || 'n/a'})`)
      errors.push(`${v.name}: ${e.message}`)
      await pool.end().catch(() => {})
    }
  }

  // HTTP probe doubles as last-resort migration path: if HTTP works,
  // password/host are right and WS/SCRAM routing is the culprit.
  try {
    console.log('[variant] http: trying Neon HTTP migration')
    await migrateViaHttp(neon, directRaw)
    console.log('[variant] http: CONNECTED (WS auth broken, HTTP works)')
    return
  } catch (e) {
    console.error(`[variant] http: failed: ${e.message} (code=${e.code || 'n/a'})`)
    errors.push(`http: ${e.message}`)
  }
  throw new Error(`all Neon variants failed -> ${errors.join(' | ')}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error('migrate-neon-ws failed:', e.message); process.exit(1) })
}
