import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'

const db = new PrismaClient()

async function main() {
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
      passwordHash: await bcrypt.hash('12345678', 10),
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
    create: { email: 'pharma@enterprise.com', name: 'Sunrise Pharmacy', role: 'PHARMACY_ADMIN', passwordHash: await bcrypt.hash('12345678', 10), active: true }
  })
  
  const pharmacy = await db.pharmacy.upsert({
    where: { userId: pharmaUser.id },
    update: {},
    create: { userId: pharmaUser.id, name: 'Sunrise Pharmacy Branch 1', verificationStatus: 'APPROVED', address: '123 Main St' }
  })

  const med = await db.medicine.create({ data: { name: 'Paracetamol 500mg', genericName: 'Paracetamol', manufacturer: 'GSK', category: 'Fever' } })
  const package = await db.medicinePackage.create({ data: { medicineId: med.id, packSize: '10 Tablets', mrpPaise: 2500n } })
  const batch = await db.medicineBatch.create({ data: { medicinePackageId: package.id, batchNumber: 'BAT123', expiryDate: new Date('2028-01-01') } })
  
  const stock = await db.pharmacyStock.create({ data: { pharmacyId: pharmacy.id, medicineBatchId: batch.id, quantity: 100, sellingPricePaise: 2000n } })
  
  await db.inventoryTransaction.create({ data: { pharmacyId: pharmacy.id, stockId: stock.id, type: 'PURCHASE', quantity: 100, performedBy: 'SYSTEM' } })

  console.log('✅ Enterprise Seed Complete!')
  console.log('You can login with drsharma@enterprise.com or pharma@enterprise.com (PW: 12345678)')
}

main().catch(e => {
  console.error(e)
  process.exit(1)
}).finally(async () => {
  await db.$disconnect()
})

