// Generate docs/API_ROUTES.md — the API route table (AI KAIN audit item 13).
//
// Scans src/app/api/**/route.ts and, per exported handler, records:
// method, path, auth (guessed from code), mutating?, input validation,
// and which generic-500 error envelope wraps it.
//
// Usage:
//   node scripts/generate-api-routes.mjs           # (re)write docs/API_ROUTES.md
//   node scripts/generate-api-routes.mjs --check   # exit 1 if the doc is stale
//
// Output is deterministic (sorted, no timestamps) so --check is stable.
// Auth is a file-level guess from the guards present in the file
// (roleGate/requireRole/requireSession/getSession/cron secret/webhook
// secret/ASHA gate); a handler may add its own role/ownership checks —
// the source file is the authority.

import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const apiDir = join(root, 'src/app/api')
const outFile = join(root, 'docs/API_ROUTES.md')
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walk(p))
    else if (entry.name === 'route.ts') out.push(p)
  }
  return out
}

function routePath(file) {
  const rel = relative(join(root, 'src/app'), dirname(file))
  return '/' + rel.split('/').join('/')
}

function constArrayRoles(src, name) {
  const m = src.match(new RegExp(`const ${name}\\s*(?::[^=]+)?=\\s*\\[([^\\]]*)\\]`))
  if (!m) return null
  const roles = [...m[1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1])
  return roles.length ? roles : null
}

function guessAuth(src) {
  const parts = []
  if (/x-cron-secret/.test(src)) parts.push('cron secret (`x-cron-secret`)')
  if (/requireAshaWorker/.test(src)) parts.push('session: ASHA worker')
  if (/verifyCallbackSecret|CALLBACK_SECRET|verifyWebhook|constructEvent|authenticate\w*Callback|webhook.*signature|signature.*webhook/i.test(src)) {
    parts.push('webhook/callback secret or signature')
  }
  const roles = new Set()
  for (const m of src.matchAll(/(?:roleGate|requireRole)\(\s*req\s*,\s*\[([^\]]*)\]/g)) {
    for (const r of m[1].matchAll(/'([A-Z_]+)'/g)) roles.add(r[1])
  }
  for (const m of src.matchAll(/(?:roleGate|requireRole)\(\s*req\s*,\s*([A-Z][A-Z0-9_]*)\s*\)/g)) {
    const resolved = constArrayRoles(src, m[1])
    if (resolved) resolved.forEach((r) => roles.add(r))
    else roles.add(m[1])
  }
  if (roles.size) parts.push(`session, role: ${[...roles].sort().join('/')}`)
  else if (/requireSession|getSession/.test(src)) {
    const checked = new Set([...src.matchAll(/session\.role\s*(?:!==|===|!=|==)\s*'([A-Z_]+)'/g)].map((x) => x[1]))
    parts.push(checked.size ? `session (+ in-handler role check: ${[...checked].sort().join('/')})` : 'session (any role)')
  }
  if (/adminMfaGate|requireAdminMfa/.test(src)) parts.push('+ admin MFA gate')
  return parts.length ? parts.join('; ') : 'public (no session check found)'
}

function validationOf(src, mutating) {
  if (/from '@\/lib\/validation'/.test(src) && /parseBody|parseQuery|parseParams|validateInput/.test(src)) {
    return 'zod (`@/lib/validation`)'
  }
  if (/from 'zod'/.test(src) && /z\.object|safeParse/.test(src)) return 'zod (route-local schema)'
  if (/parseBackupReport/.test(src)) return 'custom validator (`parseBackupReport`)'
  if (/export const (?:GET|POST|PUT|PATCH|DELETE) = withApiErrorEnvelope\(\w+\)/.test(src) && /from '\.\.\/route'/.test(src)) {
    return 'inherited (re-exported handler)'
  }
  return mutating ? 'NONE ⚠' : 'none (no input read)'
}

const files = walk(apiDir)
const rows = []
let handlerCount = 0
let mutatingCount = 0
let validatedMutating = 0

for (const file of files) {
  const src = readFileSync(file, 'utf8')
  const rel = relative(root, file)
  const path = routePath(file)
  const auth = guessAuth(src)
  for (const method of METHODS) {
    const exportRe = new RegExp(`^export const ${method} = ([^\\n]*)`, 'm')
    const fnRe = new RegExp(`^export async function ${method}\\s*\\(`, 'm')
    const m = src.match(exportRe)
    let envelope = null
    if (m) {
      if (m[1].includes('withObservability')) envelope = '`withObservability`'
      else if (m[1].includes('withApiErrorEnvelope')) envelope = '`withApiErrorEnvelope`'
      else envelope = 'NONE ⚠'
    } else if (fnRe.test(src)) {
      envelope = 'NONE ⚠ (bare export)'
    } else {
      continue
    }
    handlerCount += 1
    const mutating = MUTATING.has(method)
    if (mutating) mutatingCount += 1
    const validation = validationOf(src, mutating)
    if (mutating && !validation.startsWith('NONE')) validatedMutating += 1
    rows.push({ method, path, auth, mutating: mutating ? 'yes' : 'no', validation, envelope, rel })
  }
}

rows.sort((a, b) => a.path.localeCompare(b.path) || METHODS.indexOf(a.method) - METHODS.indexOf(b.method))

const lines = []
lines.push('# API routes (generated)')
lines.push('')
lines.push('> Generated by `scripts/generate-api-routes.mjs` — do not edit by hand.')
lines.push('> Regenerate: `bun run docs:api-routes` (or `node scripts/generate-api-routes.mjs`).')
lines.push('> Freshness check: `node scripts/generate-api-routes.mjs --check`.')
lines.push('')
lines.push(`- Route files: **${files.length}**`)
lines.push(`- Handlers (method + path): **${handlerCount}**`)
lines.push(`- Mutating handlers (POST/PUT/PATCH/DELETE): **${mutatingCount}**, of which with input validation: **${validatedMutating}**`)
lines.push('')
lines.push('## Conventions')
lines.push('')
lines.push('- **Auth** is a file-level guess from the guards in the source (roleGate /')
lines.push('  requireRole / requireSession / getSession / cron secret / webhook secret /')
lines.push('  ASHA gate). Handlers may add ownership and role checks of their own; the')
lines.push('  source file is the authority. "Public" means no session check was found')
lines.push('  in the file (login/OTP/catalogue-style endpoints, rate-limited where noted')
lines.push('  in code).')
lines.push('- **Validation**: mutating handlers validate input with a zod schema via')
lines.push('  `@/lib/validation` (`parseBody`/`parseQuery`/`parseParams`/`validateInput`),')
lines.push('  including no-input action endpoints (`emptyBodySchema`: absent/`{}` body,')
lines.push('  malformed JSON is a 400). Unknown fields are stripped, not rejected.')
lines.push('- **Error envelope**: every handler is wrapped so an uncaught error returns')
lines.push('  HTTP 500 `{ success:false, error:{ code:"INTERNAL_ERROR", message:"An')
lines.push('  internal error occurred…", request_id } }` — raw `err.message`/stack never')
lines.push('  reaches the client. `withObservability` additionally logs timing/session;')
lines.push('  `withApiErrorEnvelope` is the lightweight equivalent (see')
lines.push('  `src/lib/api-error-envelope.ts`). Upstream/provider errors are sanitised')
lines.push('  with `safeProviderError` (code/status kept, message replaced). Typed')
lines.push('  domain errors whose messages are designed in `src/lib` (state-transition,')
lines.push('  erasure, settlement, stock) are returned as-is after an `instanceof` check.')
lines.push('- Success shape: `{ success:true, data:… }`; handled errors:')
lines.push('  `{ success:false, error:{ code, message } }` (see `src/lib/api.ts`).')
lines.push('')
lines.push('## Routes')
lines.push('')
lines.push('| Method | Path | Auth (from code) | Mutating | Validation | Error envelope | Source |')
lines.push('|---|---|---|---|---|---|---|')
for (const r of rows) {
  lines.push(`| ${r.method} | \`${r.path}\` | ${r.auth} | ${r.mutating} | ${r.validation} | ${r.envelope} | \`${r.rel}\` |`)
}
lines.push('')
const content = lines.join('\n')

if (process.argv.includes('--check')) {
  const current = existsSync(outFile) ? readFileSync(outFile, 'utf8') : ''
  if (current !== content) {
    console.error('docs/API_ROUTES.md is stale — run: node scripts/generate-api-routes.mjs')
    process.exit(1)
  }
  console.log(`docs/API_ROUTES.md up to date (${files.length} files, ${handlerCount} handlers)`)
} else {
  writeFileSync(outFile, content)
  console.log(`wrote docs/API_ROUTES.md (${files.length} files, ${handlerCount} handlers, ${mutatingCount} mutating, ${validatedMutating} validated)`)
}
