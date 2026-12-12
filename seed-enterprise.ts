import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'

const db = new PrismaClient()

// --- Production guard (P0): demo seed data must never land in production ---
// Refuses to run when NODE_ENV=production unless ALLOW_PROD_SEED=true is set
// explicitly, and even then SEED_DEMO_PASSWORD must be provided (no default).
function assertSeedAllowed(devDefaultPassword: string): string {
  const isProd = process.env.NODE_ENV === 'production'
  if (isProd && process.env.ALLOW_PROD_SEED !== 'true') {
    console.error(
      'Refusing to seed: NODE_ENV=production. Set ALLOW_PROD_SEED=true only if you really mean to insert demo data.'
    )
    process.exit(1)
  }
  const password = process.env.SEED_DEMO_PASSWORD
  if (!password) {
    if (isProd) {
      console.error('Refusing to seed production without SEED_DEMO_PASSWORD set.')
      process.exit(1)
    }
    console.warn(
      'WARNING: SEED_DEMO_PASSWORD is not set — using the well-known DEV-ONLY default password for demo accounts. Never use this outside local development.'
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
  console.log('Demo accounts: drsharma@enterprise.com, pharma@enterprise.com (password: value of SEED_DEMO_PASSWORD, or the dev-only default)')
}

main().catch(e => {
  console.error(e)
  process.exit(1)
}).finally(async () => {
  await db.$disconnect()
})

