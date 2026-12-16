import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'

const db = new PrismaClient()

// --- Production guard: demo seed data (known-email accounts incl. ADMIN,
// one shared password) must never land in production by accident. ---
// "Production-like" = NODE_ENV=production OR a non-local DATABASE_URL /
// DIRECT_URL host (a Neon/Render URL with NODE_ENV unset is still prod).
// Production-like runs refuse unless ALLOW_PROD_SEED=true is set explicitly
// AND SEED_DEMO_PASSWORD is provided (>=12 chars, never the dev default).
// The dev-default password is only ever used against a local database.
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal', 'db', 'postgres'])
function isLocalDbUrl(raw: string | undefined): boolean {
  if (!raw) return true // no URL configured: Prisma fails on its own; nothing remote to protect
  if (raw.startsWith('file:')) return true
  try { return LOCAL_DB_HOSTS.has(new URL(raw).hostname.toLowerCase()) } catch { return false }
}
function assertSeedAllowed(devDefaultPassword: string): string {
  const isProdLike =
    process.env.NODE_ENV === 'production' ||
    !isLocalDbUrl(process.env.DATABASE_URL) ||
    !isLocalDbUrl(process.env.DIRECT_URL)
  if (isProdLike && process.env.ALLOW_PROD_SEED !== 'true') {
    console.error(
      'Refusing to seed: production-like target (NODE_ENV=production or non-local database host). Demo accounts must not be seeded there; set ALLOW_PROD_SEED=true only for an intentional demo deployment.'
    )
    process.exit(1)
  }
  const password = process.env.SEED_DEMO_PASSWORD
  if (isProdLike) {
    if (!password || password.length < 12 || password === devDefaultPassword) {
      console.error('Refusing to seed a production-like target without a strong SEED_DEMO_PASSWORD (>=12 chars, not the dev default).')
      process.exit(1)
    }
    return password
  }
  if (!password) {
    console.warn(
      'WARNING: SEED_DEMO_PASSWORD is not set — using the well-known DEV-ONLY default password for demo accounts on this LOCAL database. Never use this outside local development.'
    )
    return devDefaultPassword
  }
  return password
}

async function main() {
  const demoPassword = assertSeedAllowed('12345678')
  const demoPasswordHash = await bcrypt.hash(demoPassword, 10)
  console.log('🌱 Seeding Enterprise Healthcare Data...')

  // 1. Roles
  console.log('Creating Roles...')
  const roles = ['PATIENT', 'DOCTOR', 'PHARMACY_OWNER', 'PHARMACIST', 'DELIVERY']
  for (const r of roles) {
    await db.role.upsert({
      where: { name: r },
      update: {},
      create: { name: r }
    })
  }

  // 2. Doctor working in multiple clinics
  console.log('Creating Dr. Sharma...')
  const docRole = await db.role.findUnique({ where: { name: 'DOCTOR' }})
  const docUser = await db.user.upsert({
    where: { email: 'drsharma@enterprise.com' },
    update: {},
    create: {
      email: 'drsharma@enterprise.com',
      name: 'Dr. Sharma',
      role: 'DOCTOR', // Legacy
      passwordHash: demoPasswordHash,
      active: true,
      userRoles: {
        create: { roleId: docRole!.id }
      }
    }
  })

  const doctor = await db.doctor.upsert({
    where: { userId: docUser.id },
    update: {},
    create: { userId: docUser.id, specialty: 'General Physician' }
  })

  // 3. Clinics
  console.log('Creating Sunrise & Apollo Clinics...')
  const sunrise = await db.clinic.create({ data: { name: 'Sunrise Clinic (Owned)', verificationStatus: 'APPROVED' } })
  const apollo = await db.clinic.create({ data: { name: 'Apollo Clinic (Consultant)', verificationStatus: 'APPROVED' } })

  // 4. DoctorClinic Relationships
  console.log('Assigning Doctor to Multiple Clinics...')
  await db.doctorClinic.create({ data: { doctorId: doctor.id, clinicId: sunrise.id, relationshipType: 'OWNER', consultationFeePaise: 50000n } }) // Rs 500
  await db.doctorClinic.create({ data: { doctorId: doctor.id, clinicId: apollo.id, relationshipType: 'CONSULTANT', consultationFeePaise: 100000n } }) // Rs 1000

  // 5. Pharmacy & Inventory Ledger
  console.log('Creating Pharmacy & Inventory...')
  const pharmaUser = await db.user.upsert({
    where: { email: 'pharma@enterprise.com' },
    update: {},
    create: { email: 'pharma@enterprise.com', name: 'Sunrise Pharmacy', role: 'PHARMACY_ADMIN', passwordHash: demoPasswordHash, active: true }
  })
  
  const pharmacy = await db.pharmacy.upsert({
    where: { userId: pharmaUser.id },
    update: {},
    create: { userId: pharmaUser.id, name: 'Sunrise Pharmacy Branch 1', verificationStatus: 'APPROVED', address: '123 Main St' }
  })

  const med = await db.medicine.create({ data: { name: 'Paracetamol 500mg', genericName: 'Paracetamol', manufacturer: 'GSK', category: 'Fever' } })
  const medPackage = await db.medicinePackage.create({ data: { medicineId: med.id, packSize: '10 Tablets', mrpPaise: 2500n } })
  const batch = await db.medicineBatch.create({ data: { medicinePackageId: medPackage.id, batchNumber: 'BAT123', expiryDate: new Date('2028-01-01') } })
  
  const stock = await db.pharmacyStock.create({ data: { pharmacyId: pharmacy.id, medicineBatchId: batch.id, quantity: 100, sellingPricePaise: 2000n } })
  
  await db.inventoryTransaction.create({ data: { pharmacyId: pharmacy.id, stockId: stock.id, type: 'PURCHASE', quantity: 100, performedBy: 'SYSTEM' } })

  console.log('✅ Enterprise Seed Complete!')
  console.log('Demo accounts: drsharma@enterprise.com, pharma@enterprise.com (password from SEED_DEMO_PASSWORD; dev-only default on local DBs only)')
}

main().catch(e => {
  console.error(e)
  process.exit(1)
}).finally(async () => {
  await db.$disconnect()
})

