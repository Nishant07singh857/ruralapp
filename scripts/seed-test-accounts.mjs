// Test accounts for papa to check every role landing.
// Guarded: runs only with SEED_TEST_ACCOUNTS=true and a password from
// TEST_ACCOUNT_PASSWORD (never hardcoded, never printed). Idempotent upserts.
// Usage (Render shell / local with DATABASE_URL):
//   SEED_TEST_ACCOUNTS=true TEST_ACCOUNT_PASSWORD='...' node scripts/seed-test-accounts.mjs
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'
import { neonConfig } from '@neondatabase/serverless'
import { PrismaNeon } from '@prisma/adapter-neon'
import ws from 'ws'

if (process.env.SEED_TEST_ACCOUNTS !== 'true') { console.error('Refusing: set SEED_TEST_ACCOUNTS=true'); process.exit(1) }
const password = process.env.TEST_ACCOUNT_PASSWORD || ''
if (password.length < 10) { console.error('Refusing: TEST_ACCOUNT_PASSWORD must be 10+ chars'); process.exit(1) }
const url = process.env.DIRECT_URL || process.env.DATABASE_URL || ''
if (!url) { console.error('Refusing: DATABASE_URL/DIRECT_URL missing'); process.exit(1) }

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
  const user = await db.user.upsert({
    where: { email: a.email },
    update: { name: a.name, role: a.role, passwordHash: hash, isVerified: true, active: true },
    create: { ...a, passwordHash: hash, isVerified: true, preferredLanguage: 'en' },
  })
  // Universal login reads held roles from UserRole; seed it explicitly so
  // role landing/switching is correct without login-time legacy sync.
  const roleRow = await db.role.upsert({ where: { name: a.role }, update: {}, create: { name: a.role, description: a.role } })
  await db.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: roleRow.id } }, update: {}, create: { userId: user.id, roleId: roleRow.id } })
  if (a.role === 'PATIENT') await db.patient.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, city: 'Test City', pincode: '110001' } })
  if (a.role === 'DOCTOR') await db.doctor.upsert({ where: { userId: user.id }, update: { verificationStatus: 'APPROVED' }, create: { userId: user.id, specialty: 'General Medicine', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'PHARMACY_ADMIN') await db.pharmacy.upsert({ where: { userId: user.id }, update: { verificationStatus: 'APPROVED' }, create: { userId: user.id, name: 'Test Pharmacy — Nirvya', ownerName: a.name, address: 'Test address', city: 'Test City', pincode: '110001', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'LAB_ADMIN') await db.lab.upsert({ where: { userId: user.id }, update: { verificationStatus: 'APPROVED' }, create: { userId: user.id, name: 'Test Lab — Nirvya', ownerName: a.name, address: 'Test address', city: 'Test City', pincode: '110001', verificationStatus: 'APPROVED', verifiedAt: new Date() } })
  if (a.role === 'DELIVERY_PARTNER') await db.deliveryPartnerProfile.upsert({ where: { userId: user.id }, update: { available: true }, create: { userId: user.id, available: true, vehicleType: 'BIKE' } })
  console.log('ready:', a.email, a.role)
}
await db.$disconnect()
console.log('Done. Password was taken from env and not printed. Delete test accounts before real launch.')
