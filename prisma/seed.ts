import { db } from '../src/lib/db'

async function main() {
  console.log('🌱 Seeding database...')

  // ---------- USERS ----------
  const patientUser = await db.user.create({
    data: {
      email: 'rahul@example.com',
      phone: '9876543210',
      name: 'Rahul Sharma',
      role: 'PATIENT',
      passwordHash: 'demo',
      preferredLanguage: 'en',
    },
  })

  const pharmacyAdminUser = await db.user.create({
    data: {
      email: 'pharmacy@carewell.in',
      phone: '9123456780',
      name: 'Anjali Verma',
      role: 'PHARMACY_ADMIN',
      passwordHash: 'demo',
      preferredLanguage: 'en',
    },
  })

  const pharmacy2User = await db.user.create({
    data: {
      email: 'pharmacy@mediplus.in',
      phone: '9123456781',
      name: 'Vikram Singh',
      role: 'PHARMACY_ADMIN',
      passwordHash: 'demo',
    },
  })

  const pharmacy3User = await db.user.create({
    data: {
      email: 'pharmacy@lifeline.in',
      phone: '9123456782',
      name: 'Sunita Rao',
      role: 'PHARMACY_ADMIN',
      passwordHash: 'demo',
    },
  })

  const doctorUser = await db.user.create({
    data: {
      email: 'doctor@mehraclinic.in',
      phone: '9123456783',
      name: 'Dr. Priya Mehra',
      role: 'DOCTOR',
      passwordHash: 'demo',
    },
  })

  const adminUser = await db.user.create({
    data: {
      email: 'admin@swasth.in',
      phone: '9123456784',
      name: 'Admin User',
      role: 'ADMIN',
      passwordHash: 'demo',
    },
  })

  // ---------- PATIENT ----------
  const patient = await db.patient.create({
    data: {
      userId: patientUser.id,
      dob: new Date('1990-05-12'),
      gender: 'male',
      address: '12 Gandhi Nagar, Sector 4',
      pincode: '110001',
      city: 'Delhi',
      state: 'Delhi',
      latitude: 28.6139,
      longitude: 77.209,
      emergencyContact: '9876543211',
    },
  })

  await db.familyMember.createMany({
    data: [
      { patientId: patient.id, name: 'Self', relationship: 'Self', dob: new Date('1990-05-12'), gender: 'male' },
      { patientId: patient.id, name: 'Suresh Sharma', relationship: 'Father', dob: new Date('1960-03-10'), gender: 'male' },
      { patientId: patient.id, name: 'Meena Sharma', relationship: 'Mother', dob: new Date('1962-08-22'), gender: 'female' },
    ],
  })

  // ---------- DOCTOR ----------
  const doctor = await db.doctor.create({
    data: {
      userId: doctorUser.id,
      specialty: 'General Physician',
      qualification: 'MBBS, MD (Internal Medicine)',
      registrationNumber: 'DMC-45678',
      experienceYears: 12,
      consultationFee: 300,
      languages: 'English, Hindi',
      verificationStatus: 'APPROVED',
      verifiedAt: new Date(),
      rating: 4.7,
    },
  })

  // ---------- PHARMACIES ----------
  const pharmacy1 = await db.pharmacy.create({
    data: {
      userId: pharmacyAdminUser.id,
      name: 'Carewell Pharmacy',
      ownerName: 'Anjali Verma',
      address: 'MG Road, Connaught Place',
      pincode: '110001',
      city: 'Delhi',
      state: 'Delhi',
      latitude: 28.6315,
      longitude: 77.2167,
      drugLicenseNumber: 'DL-D-2023-0145',
      operatingHours: '8:00 AM - 10:00 PM',
      serviceRadiusKm: 8,
      rating: 4.6,
      verificationStatus: 'APPROVED',
      verifiedAt: new Date(),
    },
  })

  const pharmacy2 = await db.pharmacy.create({
    data: {
      userId: pharmacy2User.id,
      name: 'MediPlus Pharmacy',
      ownerName: 'Vikram Singh',
      address: 'Sector 18 Market, Noida',
      pincode: '201301',
      city: 'Noida',
      state: 'Uttar Pradesh',
      latitude: 28.5355,
      longitude: 77.391,
      drugLicenseNumber: 'DL-D-2023-0231',
      operatingHours: '24x7',
      serviceRadiusKm: 12,
      rating: 4.4,
      verificationStatus: 'APPROVED',
      verifiedAt: new Date(),
    },
  })

  const pharmacy3 = await db.pharmacy.create({
    data: {
      userId: pharmacy3User.id,
      name: 'Lifeline Medical Store',
      ownerName: 'Sunita Rao',
      address: 'Karol Bagh Market',
      pincode: '110005',
      city: 'Delhi',
      state: 'Delhi',
      latitude: 28.6519,
      longitude: 77.1909,
      drugLicenseNumber: 'DL-D-2022-0987',
      operatingHours: '9:00 AM - 9:00 PM',
      serviceRadiusKm: 6,
      rating: 4.2,
      verificationStatus: 'PENDING',
    },
  })

  const pharmacy4 = await db.pharmacy.create({
    data: {
      name: 'Sahyadri Medical',
      ownerName: 'Rohan Patil',
      address: 'FC Road, Pune',
      pincode: '411005',
      city: 'Pune',
      state: 'Maharashtra',
      latitude: 18.5293,
      longitude: 73.856,
      drugLicenseNumber: 'DL-MH-2023-0455',
      operatingHours: '8:00 AM - 11:00 PM',
      serviceRadiusKm: 10,
      rating: 4.5,
      verificationStatus: 'PENDING',
    },
  })

  // ---------- MEDICINES ----------
  const meds = [
    { name: 'Crocin Advance 500', genericName: 'Paracetamol', composition: 'Paracetamol', manufacturer: 'GSK', strength: '500mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 30, description: 'Fever & pain relief' },
    { name: 'Dolo 650', genericName: 'Paracetamol', composition: 'Paracetamol', manufacturer: 'Micro Labs', strength: '650mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 35, description: 'Fever reducer & painkiller' },
    { name: 'Azithral 500', genericName: 'Azithromycin', composition: 'Azithromycin', manufacturer: 'Alembic', strength: '500mg', form: 'tablet', packSize: '5 tablets', category: 'antibiotic', prescriptionRequired: true, schedule: 'H', mrp: 120, description: 'Antibacterial (Rx required)' },
    { name: 'Augmentin 625', genericName: 'Amoxicillin + Clavulanate', composition: 'Amoxicillin + Clavulanic Acid', manufacturer: 'GSK', strength: '625mg', form: 'tablet', packSize: '6 tablets', category: 'antibiotic', prescriptionRequired: true, schedule: 'H', mrp: 180, description: 'Antibiotic combination (Rx required)' },
    { name: 'Glycomet 500', genericName: 'Metformin', composition: 'Metformin Hydrochloride', manufacturer: 'USV', strength: '500mg', form: 'tablet', packSize: '20 tablets', category: 'antidiabetic', prescriptionRequired: true, schedule: 'H', mrp: 90, description: 'For Type-2 diabetes (Rx required)' },
    { name: 'Telma 40', genericName: 'Telmisartan', composition: 'Telmisartan', manufacturer: 'Glenmark', strength: '40mg', form: 'tablet', packSize: '10 tablets', category: 'antihypertensive', prescriptionRequired: true, schedule: 'H', mrp: 110, description: 'For high BP (Rx required)' },
    { name: 'Amlong A', genericName: 'Amlodipine + Atenolol', composition: 'Amlodipine 5mg + Atenolol 50mg', manufacturer: 'Micro Labs', strength: '5mg+50mg', form: 'tablet', packSize: '15 tablets', category: 'antihypertensive', prescriptionRequired: true, schedule: 'H', mrp: 85, description: 'Antihypertensive combo' },
    { name: 'Pantop D', genericName: 'Pantoprazole + Domperidone', composition: 'Pantoprazole 40mg + Domperidone 10mg', manufacturer: 'Aristo', strength: '40mg+10mg', form: 'capsule', packSize: '15 capsules', category: 'antacid', prescriptionRequired: false, schedule: 'H1', mrp: 120, description: 'For acidity & reflux' },
    { name: 'Cetzine 10', genericName: 'Cetirizine', composition: 'Cetirizine', manufacturer: 'Dr Reddys', strength: '10mg', form: 'tablet', packSize: '10 tablets', category: 'antiallergic', prescriptionRequired: false, schedule: 'OTC', mrp: 25, description: 'Antiallergic / cold relief' },
    { name: 'Shelcal 500', genericName: 'Calcium + Vitamin D3', composition: 'Calcium Carbonate + Vitamin D3', manufacturer: 'Torrent', strength: '500mg', form: 'tablet', packSize: '15 tablets', category: 'supplement', prescriptionRequired: false, schedule: 'OTC', mrp: 65, description: 'Calcium & vitamin supplement' },
    { name: 'Cremalax', genericName: 'Bisacodyl', composition: 'Bisacodyl', manufacturer: 'Sun Pharma', strength: '10mg', form: 'tablet', packSize: '10 tablets', category: 'laxative', prescriptionRequired: false, schedule: 'OTC', mrp: 18, description: 'For constipation' },
    { name: 'Volini Spray', genericName: 'Diclofenac (topical)', composition: 'Diclofenac Diethylamine', manufacturer: 'Sun Pharma', strength: '1% w/v', form: 'spray', packSize: '50 ml', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 220, description: 'Pain relief spray' },
    { name: 'Brufen 400', genericName: 'Ibuprofen', composition: 'Ibuprofen', manufacturer: 'Abbott', strength: '400mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: false, schedule: 'H1', mrp: 55, description: 'Pain & inflammation' },
    { name: 'Becosules', genericName: 'B-Complex', composition: 'Vitamin B Complex', manufacturer: 'Pfizer', strength: 'multivitamin', form: 'capsule', packSize: '15 capsules', category: 'supplement', prescriptionRequired: false, schedule: 'OTC', mrp: 35, description: 'Vitamin B complex' },
    { name: 'Insugen 100', genericName: 'Human Insulin', composition: 'Insulin (rDNA)', manufacturer: 'Biocon', strength: '100 IU/ml', form: 'injection', packSize: '10 ml vial', category: 'antidiabetic', prescriptionRequired: true, schedule: 'H', mrp: 280, description: 'Insulin for diabetes (Rx required)' },
    { name: 'Asthalin Inhaler', genericName: 'Salbutamol', composition: 'Salbutamol', manufacturer: 'Cipla', strength: '100mcg', form: 'inhaler', packSize: '200 metered doses', category: 'respiratory', prescriptionRequired: true, schedule: 'H', mrp: 175, description: 'For asthma (Rx required)' },
  ]

  const medicineRecords = await Promise.all(
    meds.map((m) => db.medicine.create({ data: m as any }))
  )

  // ---------- INVENTORY ----------
  // Pharmacy 1 (Carewell) - well stocked
  const inv1Data = [
    { medicineIdx: 0, qty: 50, mrp: 30, sp: 30, status: 'AVAILABLE' },
    { medicineIdx: 1, qty: 40, mrp: 35, sp: 35, status: 'AVAILABLE' },
    { medicineIdx: 2, qty: 15, mrp: 120, sp: 120, status: 'AVAILABLE' },
    { medicineIdx: 3, qty: 8, mrp: 180, sp: 180, status: 'LIMITED' },
    { medicineIdx: 5, qty: 20, mrp: 110, sp: 110, status: 'AVAILABLE' },
    { medicineIdx: 7, qty: 30, mrp: 120, sp: 120, status: 'AVAILABLE' },
    { medicineIdx: 8, qty: 60, mrp: 25, sp: 25, status: 'AVAILABLE' },
    { medicineIdx: 12, qty: 25, mrp: 55, sp: 55, status: 'AVAILABLE' },
  ]
  for (const i of inv1Data) {
    await db.inventory.create({
      data: {
        pharmacyId: pharmacy1.id,
        medicineId: medicineRecords[i.medicineIdx].id,
        batchNumber: `BATCH-${pharmacy1.id.slice(0, 4)}-${i.medicineIdx}`,
        expiryDate: new Date('2026-12-31'),
        quantity: i.qty,
        mrp: i.mrp,
        sellingPrice: i.sp,
        availabilityStatus: i.status,
      },
    })
  }

  // Pharmacy 2 (MediPlus) - different availability
  const inv2Data = [
    { medicineIdx: 0, qty: 30, mrp: 30, sp: 30, status: 'AVAILABLE' },
    { medicineIdx: 1, qty: 60, mrp: 35, sp: 34, status: 'AVAILABLE' },
    { medicineIdx: 4, qty: 25, mrp: 90, sp: 90, status: 'AVAILABLE' },
    { medicineIdx: 6, qty: 12, mrp: 85, sp: 85, status: 'LIMITED' },
    { medicineIdx: 9, qty: 40, mrp: 65, sp: 64, status: 'AVAILABLE' },
    { medicineIdx: 13, qty: 35, mrp: 35, sp: 35, status: 'AVAILABLE' },
    { medicineIdx: 14, qty: 5, mrp: 280, sp: 280, status: 'LIMITED' },
  ]
  for (const i of inv2Data) {
    await db.inventory.create({
      data: {
        pharmacyId: pharmacy2.id,
        medicineId: medicineRecords[i.medicineIdx].id,
        batchNumber: `BATCH-${pharmacy2.id.slice(0, 4)}-${i.medicineIdx}`,
        expiryDate: new Date('2027-06-30'),
        quantity: i.qty,
        mrp: i.mrp,
        sellingPrice: i.sp,
        availabilityStatus: i.status,
      },
    })
  }

  // Pharmacy 3 (Lifeline) - small inventory
  const inv3Data = [
    { medicineIdx: 1, qty: 20, mrp: 35, sp: 36, status: 'AVAILABLE' },
    { medicineIdx: 10, qty: 25, mrp: 18, sp: 18, status: 'AVAILABLE' },
    { medicineIdx: 11, qty: 10, mrp: 220, sp: 220, status: 'AVAILABLE' },
  ]
  for (const i of inv3Data) {
    await db.inventory.create({
      data: {
        pharmacyId: pharmacy3.id,
        medicineId: medicineRecords[i.medicineIdx].id,
        batchNumber: `BATCH-${pharmacy3.id.slice(0, 4)}-${i.medicineIdx}`,
        expiryDate: new Date('2026-03-15'),
        quantity: i.qty,
        mrp: i.mrp,
        sellingPrice: i.sp,
        availabilityStatus: i.status,
      },
    })
  }

  // ---------- PRESCRIPTIONS ----------
  const prescription = await db.prescription.create({
    data: {
      patientId: patient.id,
      doctorId: doctor.id,
      doctorName: 'Dr. Priya Mehra',
      status: 'VERIFIED',
      issuedAt: new Date('2025-01-15'),
      verifiedAt: new Date('2025-01-15'),
      notes: 'For blood pressure and diabetes management',
      items: {
        create: [
          { medicineName: 'Telma 40', strength: '40mg', dosage: '1 tablet', frequency: 'OD (morning)', duration: '30 days', quantity: 30, instructions: 'Take with water after breakfast' },
          { medicineName: 'Glycomet 500', strength: '500mg', dosage: '1 tablet', frequency: 'BD', duration: '30 days', quantity: 60, instructions: 'After meals' },
        ],
      },
    },
  })

  // ---------- SAMPLE ORDERS ----------
  const order1 = await db.order.create({
    data: {
      orderCode: 'ORD-100001',
      patientId: patient.id,
      pharmacyId: pharmacy1.id,
      status: 'DELIVERED',
      fulfilmentType: 'DELIVERY',
      medicineTotal: 220,
      deliveryFee: 30,
      platformFee: 10,
      taxAmount: 12,
      totalAmount: 272,
      prescriptionId: prescription.id,
      deliveryAddress: '12 Gandhi Nagar, Sector 4, Delhi',
      deliveryPincode: '110001',
      items: {
        create: [
          { medicineId: medicineRecords[5].id, medicineName: 'Telma 40', quantity: 1, price: 110, mrp: 110 },
          { medicineId: medicineRecords[8].id, medicineName: 'Cetzine 10', quantity: 4, price: 25, mrp: 25 },
        ],
      },
      statusHistory: {
        create: [
          { status: 'REQUESTED', createdAt: new Date('2025-01-16T10:00:00Z') },
          { status: 'CONFIRMED', createdAt: new Date('2025-01-16T10:15:00Z') },
          { status: 'PREPARING', createdAt: new Date('2025-01-16T10:30:00Z') },
          { status: 'OUT_FOR_DELIVERY', createdAt: new Date('2025-01-16T11:30:00Z') },
          { status: 'DELIVERED', createdAt: new Date('2025-01-16T12:30:00Z') },
        ],
      },
      payment: {
        create: { amount: 272, method: 'UPI', status: 'SUCCESS', transactionId: 'UPI-7283782732' },
      },
      delivery: {
        create: { partnerName: 'Rajesh Kumar', partnerPhone: '9988776655', status: 'DELIVERED', etaMinutes: 90, otp: '4821' },
      },
    },
  })

  const order2 = await db.order.create({
    data: {
      orderCode: 'ORD-100002',
      patientId: patient.id,
      pharmacyId: pharmacy2.id,
      status: 'OUT_FOR_DELIVERY',
      fulfilmentType: 'DELIVERY',
      medicineTotal: 90,
      deliveryFee: 30,
      platformFee: 10,
      taxAmount: 5,
      totalAmount: 135,
      deliveryAddress: '12 Gandhi Nagar, Sector 4, Delhi',
      deliveryPincode: '110001',
      items: {
        create: [
          { medicineId: medicineRecords[4].id, medicineName: 'Glycomet 500', quantity: 1, price: 90, mrp: 90 },
        ],
      },
      statusHistory: {
        create: [
          { status: 'REQUESTED', createdAt: new Date('2025-02-10T09:00:00Z') },
          { status: 'CONFIRMED', createdAt: new Date('2025-02-10T09:20:00Z') },
          { status: 'OUT_FOR_DELIVERY', createdAt: new Date('2025-02-10T10:00:00Z') },
        ],
      },
      payment: {
        create: { amount: 135, method: 'CARD', status: 'SUCCESS', transactionId: 'CARD-88237326' },
      },
      delivery: {
        create: { partnerName: 'Imran Khan', partnerPhone: '9988776654', status: 'IN_TRANSIT', etaMinutes: 35, otp: '9210' },
      },
    },
  })

  // ---------- MEDICINE REQUEST (broadcast example) ----------
  const medRequest = await db.medicineRequest.create({
    data: {
      patientId: patient.id,
      medicineName: 'Augmentin 625',
      medicineId: medicineRecords[3].id,
      quantity: 1,
      prescriptionId: prescription.id,
      status: 'RESPONDED',
      radiusKm: 10,
      latitude: 28.6139,
      longitude: 77.209,
      pincode: '110001',
      city: 'Delhi',
      notes: 'Required urgently for infection',
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      responses: {
        create: [
          { pharmacyId: pharmacy1.id, status: 'AVAILABLE', quantity: 8, price: 180, pickupTime: 'Within 30 min', deliveryTime: '60 min', notes: 'In stock' },
          { pharmacyId: pharmacy2.id, status: 'CAN_SOURCE', quantity: 1, price: 195, pickupTime: 'Tomorrow 11 AM', deliveryTime: 'Tomorrow 1 PM', notes: 'Will source from distributor' },
        ],
      },
    },
  })

  // ---------- NOTIFICATIONS ----------
  await db.notification.createMany({
    data: [
      { userId: patientUser.id, type: 'ORDER_CONFIRMED', title: 'Order Confirmed', message: 'Your order ORD-100002 has been confirmed by MediPlus Pharmacy.', data: JSON.stringify({ orderId: order2.id }) },
      { userId: patientUser.id, type: 'DELIVERY_ARRIVING', title: 'Out for Delivery', message: 'Order ORD-100002 is on the way. Arriving in ~35 min.', data: JSON.stringify({ orderId: order2.id }) },
      { userId: patientUser.id, type: 'PHARMACY_RESPONDED', title: 'Pharmacy Responded', message: 'Carewell Pharmacy responded to your Augmentin 625 request.', data: JSON.stringify({ requestId: medRequest.id }) },
      { userId: pharmacyAdminUser.id, type: 'MEDICINE_REQUEST_CREATED', title: 'New Medicine Request', message: 'Augmentin 625 - 1 unit. Patient: Rahul Sharma', data: JSON.stringify({ requestId: medRequest.id }) },
      { userId: adminUser.id, type: 'PHARMACY_VERIFICATION_PENDING', title: 'Verification Pending', message: 'Lifeline Medical Store & Sahyadri Medical awaiting review', data: '{}' },
    ],
  })

  // ---------- AUDIT LOG ----------
  await db.auditLog.createMany({
    data: [
      { actorId: adminUser.id, actorRole: 'ADMIN', action: 'PHARMACY_APPROVED', resourceType: 'Pharmacy', resourceId: pharmacy1.id, metadata: JSON.stringify({ name: pharmacy1.name }) },
      { actorId: adminUser.id, actorRole: 'ADMIN', action: 'PHARMACY_APPROVED', resourceType: 'Pharmacy', resourceId: pharmacy2.id, metadata: JSON.stringify({ name: pharmacy2.name }) },
      { actorId: doctorUser.id, actorRole: 'DOCTOR', action: 'PRESCRIPTION_CREATED', resourceType: 'Prescription', resourceId: prescription.id, metadata: JSON.stringify({ patient: 'Rahul Sharma' }) },
    ],
  })

  console.log('✅ Seed completed')
  console.log(`  - Users: 6 (patient, 3 pharmacy admins, doctor, admin)`)
  console.log(`  - Pharmacies: 4 (2 approved, 2 pending)`)
  console.log(`  - Medicines: ${medicineRecords.length}`)
  console.log(`  - Inventory records created`)
  console.log(`  - Sample orders: 2`)
  console.log(`  - Sample medicine request with responses`)
  console.log(`  - Notifications & audit logs seeded`)

  console.log('\n📋 Demo login accounts (use any email, password: demo):')
  console.log('  Patient: rahul@example.com')
  console.log('  Pharmacy: pharmacy@carewell.in')
  console.log('  Doctor:  doctor@mehraclinic.in')
  console.log('  Admin:   admin@swasth.in')
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
