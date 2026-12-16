// Static guards for scripts/secrets/prod-safety (report §9 item 8 + HIGH 26).
// These read the script sources as text: a guard that gets deleted or a
// secret-logging line that creeps back in fails here before it ships.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { diag, buildVariants } from '../../scripts/migrate-neon-ws.mjs'

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('seed-test-accounts: local-only, no prod ADMIN minting', () => {
  const src = read('scripts/seed-test-accounts.mjs')
  it('refuses production with no override', () => {
    expect(src).toContain("process.env.NODE_ENV === 'production'")
    expect(src).not.toMatch(/ALLOW.*TEST.*ACCOUNT.*=.*true.*production/i)
  })
  it('refuses non-local database hosts', () => {
    expect(src).toContain('isLocalDbUrl')
    expect(src).toMatch(/host is not local/)
  })
  it('re-run never resets password / reactivates existing accounts', () => {
    expect(src).toContain('findUnique')
    expect(src).toMatch(/already exists, untouched/)
    // no upsert-update path that rewrites credentials on an existing user
    expect(src).not.toMatch(/user\.upsert/)
    expect(src).not.toMatch(/update:\s*\{[^}]*passwordHash/)
    expect(src).not.toMatch(/update:\s*\{[^}]*active:\s*true/)
  })
})

describe('demo seeds: production-like target guard + no default password there', () => {
  for (const file of ['prisma/seed.ts', 'seed-enterprise.ts']) {
    it(`${file} treats non-local DB host as production-like`, () => {
      const src = read(file)
      expect(src).toContain('isLocalDbUrl(process.env.DATABASE_URL)')
      expect(src).toContain("process.env.NODE_ENV === 'production'")
      expect(src).toContain('ALLOW_PROD_SEED')
      // strong env password required on production-like targets
      expect(src).toMatch(/SEED_DEMO_PASSWORD.*>=12|password\.length < 12/)
      expect(src).toContain('password === devDefaultPassword')
    })
  }
})

describe('no secret logging in scripts / .zscripts / load / examples', () => {
  const dirs = ['scripts', '.zscripts', 'load', 'load/lib', 'examples/websocket']
  const files: string[] = ['prisma/seed.ts', 'seed-enterprise.ts']
  for (const d of dirs) {
    for (const f of readdirSync(join(root, d))) {
      if (/\.(mjs|js|ts|sh|py)$/.test(f)) files.push(join(d, f))
    }
  }
  it('no echo/console line interpolates a secret-bearing variable', () => {
    const bad: string[] = []
    for (const file of files) {
      read(file).split('\n').forEach((line, i) => {
        if (!/(console\.(log|error|warn|info|debug)|\becho\b|\bprintf\b)/.test(line)) return
        // shell interpolation of a secret var, or JS interpolation of one
        if (/\$\{?[A-Z_]*(DATABASE_URL|DIRECT_URL|PASSWORD|SECRET|TOKEN|API_KEY)\b/.test(line)) {
          bad.push(`${file}:${i + 1}`)
        }
        if (/\$\{[^}]*\b(password|secret|token|apiKey|otp)\b[^}]*\}/i.test(line) && !/not printed|must be|missing/.test(line)) {
          bad.push(`${file}:${i + 1}`)
        }
      })
    }
    expect(bad).toEqual([])
  })
  it('.zscripts/start.sh does not echo DATABASE_URL', () => {
    const src = read('.zscripts/start.sh')
    expect(src).not.toMatch(/echo[^"\n]*\$DATABASE_URL/)
    expect(src).toContain('value not logged')
  })
})

describe('migrate-neon-ws: no password fingerprint, no cleartext auth (HIGH 26)', () => {
  const src = read('scripts/migrate-neon-ws.mjs')
  it('source has no pwLen/pwSha/pwSpecial diagnostics', () => {
    expect(src).not.toMatch(/pwLen|pwSha|pwSpecial|pwEncodedInUrl/)
  })
  it('source has no cleartext-password pipeline variant', () => {
    expect(src).not.toMatch(/pipeline:\s*'password'/)
    expect(src).not.toContain('ws-cleartext')
  })
  it('diag() returns no password-derived fields', () => {
    const d = diag('postgresql://user:synthetic-pass-123@ep-x.c-5.aws.neon.tech/db?sslmode=require')
    const json = JSON.stringify(d)
    expect(json).not.toContain('synthetic-pass-123')
    expect(d).not.toHaveProperty('pwLen')
    expect(d).not.toHaveProperty('pwSha8')
    expect(d).not.toHaveProperty('pwSpecial')
    expect(d.host).toContain('ep-x')
  })
  it('buildVariants are SCRAM-only', () => {
    const v = buildVariants(
      'postgresql://user:synthetic-pass-123@ep-x.c-5.aws.neon.tech/db?sslmode=require',
      'postgresql://user:synthetic-pass-123@ep-x-pooler.c-5.aws.neon.tech/db?sslmode=require',
    )
    expect(v.length).toBeGreaterThan(0)
    for (const variant of v) {
      expect(variant.pipeline).not.toBe('password')
      expect(variant.name).not.toContain('cleartext')
    }
  })
})

describe('load / seed-scale / generate-medicine-images production guards', () => {
  it('load config refuses non-local and prod-looking targets', () => {
    const src = read('load/lib/config.js')
    expect(src).toContain('ALLOW_LOAD_TEST_TARGET')
    expect(src).toMatch(/production-looking BASE_URL/)
    expect(src).toMatch(/refuse a non-local BASE_URL/)
  })
  it('seed-scale refuses non-local DB hosts by default (not just /prod/)', () => {
    const src = read('scripts/seed-scale.ts')
    expect(src).toContain('ALLOW_SEED_SCALE_NONLOCAL')
    expect(src).toContain('LOCAL_DB_HOSTS')
    expect(src).toMatch(/NODE_ENV === 'production'/)
  })
  it('generate-medicine-images refuses production / non-local writes', () => {
    const src = read('scripts/generate-medicine-images.ts')
    expect(src).toContain('ALLOW_GENERATE_MEDICINE_IMAGES_NONLOCAL')
    expect(src).toMatch(/refuses to write with NODE_ENV=production/)
  })
})

describe('examples/websocket isolation + gitignore junk', () => {
  it('websocket example refuses production, loopback only, no CORS *', () => {
    const src = read('examples/websocket/server.ts')
    expect(src).toMatch(/NODE_ENV === 'production'/)
    expect(src).not.toContain('origin: "*"')
    expect(src).toContain("'127.0.0.1'")
    expect(src).toMatch(/EXAMPLE ONLY/)
  })
  it('.gitignore covers tool-results and dev.pid', () => {
    const src = read('.gitignore')
    expect(src).toMatch(/^tool-results\/$/m)
    expect(src).toMatch(/^\.zscripts\/dev\.pid$/m)
  })
})
