// LOCAL-ONLY test accounts to check every role landing.
// HARD GUARD: refuses in production (NODE_ENV=production) and refuses any
// non-local DATABASE_URL/DIRECT_URL host — known-email accounts (incl.
// ADMIN) must never be created on a deployed database. No override flag.
// Also requires SEED_TEST_ACCOUNTS=true and TEST_ACCOUNT_PASSWORD from env
// (never hardcoded, never printed). Re-runs never reset a password, change
// a role, or reactivate an existing account: existing emails are skipped.
// Usage (local only): SEED_TEST_ACCOUNTS=true TEST_ACCOUNT_PASSWORD=... node scripts/seed-test-accounts.mjs
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'
import { neonConfig } from '@neondatabase/serverless'
import { PrismaNeon } from '@prisma/adapter-neon'
import ws from 'ws'

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal', 'db', 'postgres'])
function isLocalDbUrl(raw) {
  if (!raw) return false
  if (raw.startsWith('file:')) return true
  try { return LOCAL_DB_HOSTS.has(new URL(raw).hostname.toLowerCase()) } catch { return false }
}
if (process.env.NODE_ENV === 'production') { console.error('Refusing: seed-test-accounts must never run in production'); process.exit(1) }
if (process.env.SEED_TEST_ACCOUNTS !== 'true') { console.error('Refusing: set SEED_TEST_ACCOUNTS=true'); process.exit(1) }
const password = process.env.TEST_ACCOUNT_PASSWORD || ''
if (password.length < 10) { console.error('Refusing: TEST_ACCOUNT_PASSWORD must be 10+ chars'); process.exit(1) }
const url = process.env.DIRECT_URL || process.env.DATABASE_URL || ''
if (!url) { console.error('Refusing: DATABASE_URL/DIRECT_URL missing'); process.exit(1) }
if (!isLocalDbUrl(url)) { console.error('Refusing: DATABASE_URL/DIRECT_URL host is not local — test accounts (incl. ADMIN) are local-only'); process.exit(1) }

function neonWsUrl(raw) {
  const u = new URL(raw.trim().replace(/^(['"])(.*)\1$/, '$2'))
  for (const p of ['pgbouncer','connection_limit','pool_timeout','connect_timeout']) u.searchParams.delete(p)
  if (!u.searchParams.has('sslmode')) u.searchParams.set('sslmode','require')
  if (!u.hostname.includes('-pooler') && !u.searchParams.has('options'))
    u.searchParams.set('options', `endpoint=${u.hostname.split('.')[0]}`)
  return u.toString()
}
neonConfig.webSocketConstructor = ws
neonConfig.pipelineConnect = false
const db = url.includes('.neon.tech')
  ? new PrismaClient({ adapter: new PrismaNeon({ connectionString: neonWsUrl(url), max: 2 }) })
  : new PrismaClient({ datasources: { db: { url } } })

const hash = await bcrypt.hash(password, 10)
const accounts = [
  { email: 'patient.test@nirvyatech.in', name: 'Test Patient', role: 'PATIENT' },
  { email: 'pharmacy.test@nirvyatech.in', name: 'Test Pharmacy Owner', role: 'PHARMACY_ADMIN' },
  { email: 'doctor.test@nirvyatech.in', name: 'Test Doctor', role: 'DOCTOR' },
  { email: 'lab.test@nirvyatech.in', name: 'Test Lab Owner', role: 'LAB_ADMIN' },
  { email: 'delivery.test@nirvyatech.in', name: 'Test Delivery Partner', role: 'DELIVERY_PARTNER' },
  { email: 'admin.test@nirvyatech.in', name: 'Test Admin', role: 'ADMIN' },
]
for (const a of accounts) {
  const existing = await db.user.findUnique({ where: { email: a.email }, select: { id: true } })
  if (existing) {
    // Never reset password / change role / reactivate on re-run.
    console.log('skip (already exists, untouched):', a.email)
    continue
  }
  const user = await db.user.create({
    data: { ...a, passwordHash: hash, isVerified: true, active: true, preferredLanguage: 'en' },
  })
  // Universal login reads held roles from UserRole; seed it explicitly so
  // role landing/switching is correct without login-time legacy sync.
  const roleRow = await db.role.upsert({ where: { name: a.role }, update: {}, create: { name: a.role, description: a.role } })
  await db.userRole.create({ data: { userId: user.id, roleId: roleRow.id } })
  if (a.role === 'PATIENT') await db.patient.create({ data: { userId: user.id, city: 'Test City', pincode: '110001' } })
  if (a.role === 'DOCTOR') await db.doctor.create({ data: { userId: user.id, specialty: 'General Medicine', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'PHARMACY_ADMIN') await db.pharmacy.create({ data: { userId: user.id, name: 'Test Pharmacy — Nirvya', ownerName: a.name, address: 'Test address', city: 'Test City', pincode: '110001', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'LAB_ADMIN') await db.lab.create({ data: { userId: user.id, name: 'Test Lab — Nirvya', ownerName: a.name, address: 'Test address', city: 'Test City', pincode: '110001', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'DELIVERY_PARTNER') await db.deliveryPartnerProfile.create({ data: { userId: user.id, available: true, vehicleType: 'BIKE' } })
  console.log('ready:', a.email, a.role)
}
await db.$disconnect()
console.log('Done. Local test accounts only; password taken from env and not printed.')
