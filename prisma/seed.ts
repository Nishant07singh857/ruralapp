import { db } from '../src/lib/db'
import bcrypt from 'bcryptjs'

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

// Money: every money value below is PAISE (BigInt columns; Rs1 = 100).
// Coupon PERCENTAGE value is percent-points and is NOT scaled.
async function main() {
  console.log('🌱 Seeding database...')

  // Hash the demo password once (from SEED_DEMO_PASSWORD; dev-only default)
  const passwordHash = await bcrypt.hash(assertSeedAllowed('demo'), 10)

  // Idempotency: the referral row is created last, so its presence means a
  // previous seed completed. The whole seed runs in ONE transaction, so a
  // crash mid-seed leaves nothing behind and a re-run starts clean; a
  // re-run after success is a no-op. (A DB left partial by the pre-fix,
  // non-transactional seed must be reset once: prisma migrate reset.)
  const done = await db.referral.findUnique({ where: { code: 'SWASTHRAH1' } })
  if (done) {
    console.log('✅ Already seeded (marker SWASTHRAH1 present) — skipping, no duplicates created.')
  } else {
    await db.$transaction(async (tx) => { await seedAll(tx as any, passwordHash) }, {
      timeout: 120_000,
      maxWait: 10_000,
    })
  }
  // ASHA demo apni idempotent upsert seed hai — purani seeded DB par bhi
  // chale, dobara chale to duplicate na bane.
  await seedAshaDemo(db as any, passwordHash)
  // Demo extras (clinic timings, har-status appointments/orders,
  // delivery profile, lab QC) bhi idempotent upserts hain — purani
  // seeded DB par bhi chalein, dobara chalein to duplicate na banein.
  await seedDemoExtras(db as any, passwordHash)
}

// ---------- DEMO EXTRAS (27 Dec 2026, demo-test part A gaps) ----------
// Fresh seed par appointment booking 409 deta tha (doctor ke clinic
// timings hi nahi the), orders sirf 2 status mein the, delivery
// auto-assign ke liye profile nahi tha, aur lab report release daily
// QC gate par atakta tha. Ye function woh sab demo data idempotent
// tareeke se bharta hai (fixed codes/emails par upsert/check).
async function seedDemoExtras(db: any, passwordHash: string) {
  const now = Date.now()
  const hoursAgo = (h: number) => new Date(now - h * 3600_000)
  const daysFromNow = (d: number, hour = 10) => {
    const dt = new Date(now + d * 24 * 3600_000)
    dt.setHours(hour, 0, 0, 0)
    return dt
  }

  const doctorUser = await db.user.findUnique({ where: { email: 'doctor@mehraclinic.in' } })
  const patientUser = await db.user.findUnique({ where: { email: 'rahul@example.com' } })
  const deliveryUser = await db.user.findUnique({ where: { email: 'delivery@swasth.in' } })
  const labAdminUser = await db.user.findUnique({ where: { email: 'lab@swasth.in' } })
  if (!doctorUser || !patientUser) return // base seed nahi chala; kuch nahi karna
  const doctor = await db.doctor.findUnique({ where: { userId: doctorUser.id } })
  const patient = await db.patient.findUnique({ where: { userId: patientUser.id } })
  if (!doctor || !patient) return

  // Extra patient + doctor (demo lists ek hi naam na dikhayein)
  const patient2User = await db.user.upsert({
    where: { email: 'priya@example.com' },
    update: {},
    create: { email: 'priya@example.com', phone: '9876543212', name: 'Priya Verma', role: 'PATIENT', passwordHash, preferredLanguage: 'en' },
  })
  const patient2 = await db.patient.upsert({
    where: { userId: patient2User.id },
    update: {},
    create: {
      userId: patient2User.id, dob: new Date('1994-09-03'), gender: 'female',
      address: '45 Lajpat Nagar, Block C', pincode: '110024', city: 'Delhi', state: 'Delhi',
      latitude: 28.5677, longitude: 77.2433, emergencyContact: '9876543213',
    },
  })
  const doctor2User = await db.user.upsert({
    where: { email: 'doctor@sharmakids.in' },
    update: {},
    create: { email: 'doctor@sharmakids.in', phone: '9123456787', name: 'Dr. Arjun Sharma', role: 'DOCTOR', passwordHash },
  })
  const doctor2 = await db.doctor.upsert({
    where: { userId: doctor2User.id },
    update: {},
    create: {
      userId: doctor2User.id, specialty: 'Paediatrician', qualification: 'MBBS, MD (Paediatrics)',
      registrationNumber: 'DMC-51230', experienceYears: 8, consultationFee: 40000,
      languages: 'English, Hindi', verificationStatus: 'APPROVED', verifiedAt: new Date(), rating: 4.8,
    },
  })

  // Clinic + dono doctors ke roz ke timings (slots API yahi padhta hai)
  let clinic = await db.clinic.findFirst({ where: { name: 'Mehra Clinic' } })
  if (!clinic) {
    clinic = await db.clinic.create({
      data: { name: 'Mehra Clinic', phone: '9123456783', verificationStatus: 'APPROVED', verifiedAt: new Date() },
    })
  }
  for (const [doc, fee, start, end] of [
    [doctor, 30000, '09:00', '17:00'],
    [doctor2, 40000, '10:00', '18:00'],
  ] as const) {
    const link = await db.doctorClinic.upsert({
      where: { doctorId_clinicId: { doctorId: doc.id, clinicId: clinic.id } },
      update: { isActive: true, leftAt: null },
      create: { doctorId: doc.id, clinicId: clinic.id, relationshipType: 'OWNER', consultationFeePaise: fee, isActive: true },
    })
    for (let day = 0; day < 7; day++) {
      const existing = await db.doctorClinicSchedule.findFirst({ where: { doctorClinicId: link.id, dayOfWeek: day } })
      if (existing) {
        await db.doctorClinicSchedule.update({
          where: { id: existing.id },
          data: { startTime: start, endTime: end, slotDurationMin: 30, isActive: true },
        })
      } else {
        await db.doctorClinicSchedule.create({
          data: { doctorClinicId: link.id, dayOfWeek: day, startTime: start, endTime: end, slotDurationMin: 30, isActive: true },
        })
      }
    }
  }

  // Delivery partner profile (auto-assign iske bina kabhi nahi hota)
  if (deliveryUser) {
    await db.deliveryPartnerProfile.upsert({
      where: { userId: deliveryUser.id },
      update: { available: true, vehicleType: 'BIKE' },
      create: {
        userId: deliveryUser.id, available: true, vehicleType: 'BIKE',
        latitude: 28.6139, longitude: 77.209, locationUpdatedAt: new Date(),
        maxActiveDeliveries: 3, serviceRadiusKm: 15, rating: 4.6, ratingCount: 12,
      },
    })
  }

  // Appointments — har status ek (doctor queue + patient list demo)
  const appointments = [
    { code: 'APT-100001', patientId: patient.id, doctorId: doctor.id, at: daysFromNow(1, 10), status: 'SCHEDULED', type: 'VIDEO', reason: 'Fever since 2 days', fee: 30000, paymentStatus: 'PAID' },
    { code: 'APT-100002', patientId: patient2.id, doctorId: doctor.id, at: daysFromNow(2, 11), status: 'CONFIRMED', type: 'IN_PERSON', reason: 'BP follow-up', fee: 30000, paymentStatus: 'PAID' },
    { code: 'APT-100003', patientId: patient.id, doctorId: doctor2.id, at: hoursAgo(0.2), status: 'IN_PROGRESS', type: 'VIDEO', reason: 'Child cough and cold', fee: 40000, paymentStatus: 'PAID' },
    { code: 'APT-100004', patientId: patient2.id, doctorId: doctor.id, at: daysFromNow(-1, 12), status: 'COMPLETED', type: 'VIDEO', reason: 'Thyroid report review', fee: 30000, paymentStatus: 'PAID' },
    { code: 'APT-100005', patientId: patient.id, doctorId: doctor.id, at: daysFromNow(-2, 10), status: 'CANCELLED', type: 'AUDIO', reason: 'Rescheduled by patient', fee: 30000, paymentStatus: 'REFUNDED' },
    { code: 'APT-100006', patientId: patient2.id, doctorId: doctor2.id, at: daysFromNow(-3, 16), status: 'NO_SHOW', type: 'IN_PERSON', reason: 'Vaccination visit', fee: 40000, paymentStatus: 'PENDING' },
  ]
  for (const a of appointments) {
    await db.appointment.upsert({
      where: { appointmentCode: a.code },
      update: {},
      create: {
        appointmentCode: a.code, patientId: a.patientId, doctorId: a.doctorId,
        scheduledAt: a.at, durationMin: 30, type: a.type, status: a.status,
        reason: a.reason, fee: a.fee, paymentStatus: a.paymentStatus,
        ...(a.status === 'CANCELLED' ? { cancelledBy: a.patientId, cancelledAt: hoursAgo(50) } : {}),
      },
    })
  }

  // Orders — bache hue har status ek (ORD-100001/2 pehle se hain)
  const pharmacies = await db.pharmacy.findMany({ where: { name: { in: ['Carewell Pharmacy', 'MediPlus Pharmacy'] } } })
  const carewell = pharmacies.find((p: any) => p.name === 'Carewell Pharmacy')
  const mediplus = pharmacies.find((p: any) => p.name === 'MediPlus Pharmacy')
  const dolo = await db.medicine.findFirst({ where: { name: 'Dolo 650' } })
  const crocin = await db.medicine.findFirst({ where: { name: 'Crocin Advance 500' } })
  if (carewell && mediplus && dolo && crocin) {
    const orderSpecs = [
      { code: 'ORD-100003', status: 'REQUESTED', pharmacyId: carewell.id, patientId: patient.id, med: dolo, qty: 2, price: 3500, payStatus: 'PENDING', hours: 2 },
      { code: 'ORD-100004', status: 'PHARMACY_RESPONDED', pharmacyId: mediplus.id, patientId: patient2.id, med: crocin, qty: 1, price: 3000, payStatus: 'PENDING', hours: 5 },
      { code: 'ORD-100005', status: 'PRESCRIPTION_VERIFICATION', pharmacyId: carewell.id, patientId: patient.id, med: dolo, qty: 1, price: 3500, payStatus: 'PENDING', hours: 8 },
      { code: 'ORD-100006', status: 'CONFIRMED', pharmacyId: carewell.id, patientId: patient2.id, med: crocin, qty: 2, price: 3000, payStatus: 'SUCCESS', hours: 20 },
      { code: 'ORD-100007', status: 'PREPARING', pharmacyId: mediplus.id, patientId: patient.id, med: dolo, qty: 3, price: 3500, payStatus: 'SUCCESS', hours: 26 },
      { code: 'ORD-100008', status: 'READY_FOR_PICKUP', pharmacyId: carewell.id, patientId: patient2.id, med: dolo, qty: 1, price: 3500, payStatus: 'SUCCESS', hours: 30 },
      { code: 'ORD-100009', status: 'REJECTED', pharmacyId: mediplus.id, patientId: patient.id, med: crocin, qty: 1, price: 3000, payStatus: 'FAILED', hours: 50 },
      { code: 'ORD-100010', status: 'CANCELLED', pharmacyId: carewell.id, patientId: patient2.id, med: crocin, qty: 1, price: 3000, payStatus: 'REFUNDED', hours: 74 },
      { code: 'ORD-100011', status: 'FAILED', pharmacyId: mediplus.id, patientId: patient.id, med: dolo, qty: 1, price: 3500, payStatus: 'FAILED', hours: 98 },
      { code: 'ORD-100012', status: 'EXPIRED', pharmacyId: carewell.id, patientId: patient.id, med: crocin, qty: 2, price: 3000, payStatus: 'PENDING', hours: 122 },
      { code: 'ORD-100013', status: 'REFUNDED', pharmacyId: mediplus.id, patientId: patient2.id, med: dolo, qty: 2, price: 3500, payStatus: 'REFUNDED', hours: 146 },
    ]
    for (const o of orderSpecs) {
      const medicineTotal = o.price * o.qty
      const totalAmount = medicineTotal + 3000 + 1000
      await db.order.upsert({
        where: { orderCode: o.code },
        update: {},
        create: {
          orderCode: o.code, patientId: o.patientId, pharmacyId: o.pharmacyId,
          status: o.status, fulfilmentType: o.status === 'READY_FOR_PICKUP' ? 'PICKUP' : 'DELIVERY',
          medicineTotal, deliveryFee: 3000, platformFee: 1000, taxAmount: 0, totalAmount,
          deliveryAddress: '12 Gandhi Nagar, Sector 4, Delhi', deliveryPincode: '110001',
          createdAt: hoursAgo(o.hours),
          items: { create: [{ medicineId: o.med.id, medicineName: o.med.name, quantity: o.qty, price: o.price, mrp: o.price }] },
          statusHistory: { create: [{ status: 'REQUESTED', createdAt: hoursAgo(o.hours) }, ...(o.status !== 'REQUESTED' ? [{ status: o.status, createdAt: hoursAgo(Math.max(0, o.hours - 1)) }] : [])] },
          payment: { create: { amount: totalAmount, method: 'COD', status: o.payStatus } },
        },
      })
    }
  }

  // Lab QC — aaj ka PASS har test ke liye (report release gate).
  // Roz seed chalane par naya din ka log banta hai; usi din dobara
  // chalane par duplicate nahi.
  const lab = await db.lab.findFirst({ where: { name: 'ThyroCare Diagnostics' } })
  if (lab && labAdminUser) {
    const tests = await db.labTest.findMany({ where: { labId: lab.id } })
    const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0)
    for (const test of tests) {
      const todays = await db.labQcLog.findFirst({
        where: { labId: lab.id, testId: test.id, result: 'PASS', recordedAt: { gte: dayStart } },
      })
      if (!todays) {
        await db.labQcLog.create({
          data: {
            labId: lab.id, testId: test.id, result: 'PASS', qcLevel: 'L1',
            analyserId: 'DEMO-ANALYSER-1', recordedBy: labAdminUser.id, recordedAt: new Date(),
          },
        })
      }
    }
  }

  console.log('  - Demo extras: Mehra Clinic + roz timings (2 doctors), 6 appointments (har status), 11 orders (bache status), delivery profile, lab QC PASS (aaj), extra patient priya@example.com + doctor doctor@sharmakids.in')
}

// ---------- ASHA PANEL DEMO (21 Dec 2026) ----------
// Demo kahani (plan §7): tea-garden gaon ki ASHA, ek maa BP 150/100 +
// sir dard = RED + doctor ko referral SENT, ek navjaat HBNC visit, ek
// GREEN maa, ek high-risk (judwa) YELLOW-nazar maa, ek adult parivaar.
// Sab demo=true / clientId 'demo-asha-*' — asal data se alag pehchan.
async function seedAshaDemo(db: any, passwordHash: string) {
  const now = new Date()
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 3600_000)
  const daysAhead = (n: number) => new Date(now.getTime() + n * 24 * 3600_000)

  const ashaUser = await db.user.upsert({
    where: { email: 'asha@swasth.demo' },
    update: { role: 'ASHA_WORKER', active: true },
    create: {
      email: 'asha@swasth.demo',
      phone: '9123456790',
      name: 'Demo ASHA Didi',
      role: 'ASHA_WORKER',
      passwordHash,
      preferredLanguage: 'hi',
      isVerified: true,
    },
  })

  const worker = await db.ashaWorker.upsert({
    where: { userId: ashaUser.id },
    update: { village: 'Demo Gaon (tea garden)', active: true },
    create: {
      userId: ashaUser.id,
      village: 'Demo Gaon (tea garden)',
      block: 'Demo Block',
      district: 'Demo District',
      state: 'Assam',
      language: 'hi',
      active: true,
    },
  })

  const households = [
    {
      id: 'demo-asha-household-1', headName: 'Ramesh Orang', landmark: 'Tea garden line 3, bade ped ke paas',
      phone: '9000000001',
      members: [
        { id: 'demo-asha-member-1', name: 'Sunita Orang', kind: 'MOTHER', pregnancyWeek: 32, edd: daysAhead(56), highRisk: ['chronic_hypertension'] },
      ],
    },
    {
      id: 'demo-asha-household-2', headName: 'Biren Das', landmark: 'Nadi kinare, naav ghaat ke saamne',
      phone: '9000000002',
      members: [
        { id: 'demo-asha-member-2', name: 'Mina Das', kind: 'MOTHER', dob: daysAgo(365 * 24) },
        { id: 'demo-asha-member-3', name: 'Navjaat (Mina ka bachcha)', kind: 'CHILD', dob: daysAgo(3), birthWeightKg: 2.6 },
      ],
    },
    {
      id: 'demo-asha-household-3', headName: 'Kamal Bora', landmark: 'School ke peeche wala ghar',
      phone: '9000000003',
      members: [
        { id: 'demo-asha-member-4', name: 'Priya Bora', kind: 'MOTHER', pregnancyWeek: 20, edd: daysAhead(140) },
      ],
    },
    {
      id: 'demo-asha-household-4', headName: 'Sanjay Tanti', landmark: 'Bazaar chowk, chai dukaan ke upar',
      phone: '9000000004',
      members: [
        { id: 'demo-asha-member-5', name: 'Anita Tanti', kind: 'MOTHER', pregnancyWeek: 28, edd: daysAhead(84), highRisk: ['twins', 'hb_below_7'] },
        { id: 'demo-asha-member-6', name: 'Chotu Tanti', kind: 'CHILD', dob: daysAgo(365 * 3), birthWeightKg: 2.9 },
      ],
    },
    {
      id: 'demo-asha-household-5', headName: 'Haren Kalita', landmark: 'Mandir gali, aakhri ghar',
      phone: '9000000005',
      members: [
        { id: 'demo-asha-member-7', name: 'Haren Kalita', kind: 'ADULT', dob: daysAgo(365 * 52) },
        { id: 'demo-asha-member-8', name: 'Lata Kalita', kind: 'ADULT', dob: daysAgo(365 * 48) },
      ],
    },
  ]

  for (const h of households) {
    await db.ashaHousehold.upsert({
      where: { id: h.id },
      update: { ashaId: worker.id, headName: h.headName, landmark: h.landmark, phone: h.phone, demo: true },
      create: {
        id: h.id, ashaId: worker.id, headName: h.headName, landmark: h.landmark,
        village: 'Demo Gaon (tea garden)', phone: h.phone,
        consentGiven: true, consentAt: daysAgo(30), demo: true,
      },
    })
    for (const m of h.members) {
      const data = {
        householdId: h.id, name: m.name, kind: m.kind,
        dob: (m as any).dob ?? null, edd: (m as any).edd ?? null,
        pregnancyWeek: (m as any).pregnancyWeek ?? null,
        birthWeightKg: (m as any).birthWeightKg ?? null,
        highRisk: (m as any).highRisk ?? undefined,
      }
      await db.ashaMember.upsert({ where: { id: m.id }, update: data, create: { id: m.id, ...data } })
    }
  }

  // Maa BP wali kahani: BP 150/100 + tez sir dard = RED (plan §3/§7)
  const redVisit = await db.ashaVisit.upsert({
    where: { clientId: 'demo-asha-visit-bp-red' },
    update: { recordedAt: daysAgo(0) },
    create: {
      ashaId: worker.id, memberId: 'demo-asha-member-1',
      clientId: 'demo-asha-visit-bp-red', visitType: 'ANC',
      answers: { signs: ['severe_headache'] },
      systolic: 150, diastolic: 100, weightKg: 58,
      result: 'RED', reasons: ['sign:severe_headache', 'bp_high'],
      recordedAt: now,
    },
  })

  const referral = await db.ashaReferral.upsert({
    where: { clientId: 'demo-asha-referral-bp-red' },
    update: {},
    create: {
      ashaId: worker.id, memberId: 'demo-asha-member-1', visitId: redVisit.id,
      clientId: 'demo-asha-referral-bp-red',
      reason: 'BP 150/100 aur tez sir dard — turant doctor jaanch',
      signs: ['severe_headache'], urgency: 'RED', status: 'SENT',
    },
  })
  const sentEvent = await db.ashaReferralEvent.findFirst({
    where: { referralId: referral.id, status: 'SENT' },
  })
  if (!sentEvent) {
    await db.ashaReferralEvent.create({
      data: { referralId: referral.id, status: 'SENT', actorId: ashaUser.id, note: referral.reason },
    })
  }

  // Navjaat HBNC (din 3) — sab theek, GREEN
  await db.ashaVisit.upsert({
    where: { clientId: 'demo-asha-visit-hbnc' },
    update: { recordedAt: now },
    create: {
      ashaId: worker.id, memberId: 'demo-asha-member-3',
      clientId: 'demo-asha-visit-hbnc', visitType: 'HBNC',
      answers: { signs: [], breastfeeding: true, keptWarm: true },
      tempC: 36.8, weightKg: 2.55,
      result: 'GREEN', reasons: [],
      recordedAt: now,
    },
  })

  // GREEN maa — BP normal, koi sign nahi
  await db.ashaVisit.upsert({
    where: { clientId: 'demo-asha-visit-green' },
    update: { recordedAt: daysAgo(2) },
    create: {
      ashaId: worker.id, memberId: 'demo-asha-member-4',
      clientId: 'demo-asha-visit-green', visitType: 'ANC',
      answers: { signs: [] },
      systolic: 110, diastolic: 70, weightKg: 52,
      result: 'GREEN', reasons: [],
      recordedAt: daysAgo(2),
    },
  })

  console.log('  - ASHA demo: asha@swasth.demo (ASHA_WORKER), Demo Gaon (tea garden), 5 demo parivaar, 1 RED referral SENT')
}

async function seedAll(db: any, passwordHash: string) {

  // ---------- USERS ----------
  const patientUser = await db.user.create({
    data: {
      email: 'rahul@example.com',
      phone: '9876543210',
      name: 'Rahul Sharma',
      role: 'PATIENT',
      passwordHash: passwordHash,
      preferredLanguage: 'en',
    },
  })

  const pharmacyAdminUser = await db.user.create({
    data: {
      email: 'pharmacy@carewell.in',
      phone: '9123456780',
      name: 'Anjali Verma',
      role: 'PHARMACY_ADMIN',
      passwordHash: passwordHash,
      preferredLanguage: 'en',
    },
  })

  const pharmacy2User = await db.user.create({
    data: {
      email: 'pharmacy@mediplus.in',
      phone: '9123456781',
      name: 'Vikram Singh',
      role: 'PHARMACY_ADMIN',
      passwordHash: passwordHash,
    },
  })

  const pharmacy3User = await db.user.create({
    data: {
      email: 'pharmacy@lifeline.in',
      phone: '9123456782',
      name: 'Sunita Rao',
      role: 'PHARMACY_ADMIN',
      passwordHash: passwordHash,
    },
  })

  const doctorUser = await db.user.create({
    data: {
      email: 'doctor@mehraclinic.in',
      phone: '9123456783',
      name: 'Dr. Priya Mehra',
      role: 'DOCTOR',
      passwordHash: passwordHash,
    },
  })

  const adminUser = await db.user.create({
    data: {
      email: 'admin@swasth.in',
      phone: '9123456784',
      name: 'Admin User',
      role: 'ADMIN',
      passwordHash: passwordHash,
    },
  })

  const deliveryUser = await db.user.create({
    data: {
      email: 'delivery@swasth.in',
      phone: '9123456785',
      name: 'Rajesh Kumar',
      role: 'DELIVERY_PARTNER',
      passwordHash: passwordHash,
      preferredLanguage: 'en',
    },
  })

  // LAB_ADMIN login (final-audit F3): linked to the approved lab below so
  // the lab panel can be demoed from seed like every other role.
  const labAdminUser = await db.user.create({
    data: {
      email: 'lab@swasth.in',
      phone: '9123456786',
      name: 'Dr. Anil Kapoor',
      role: 'LAB_ADMIN',
      passwordHash: passwordHash,
      preferredLanguage: 'en',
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
      consultationFee: 30000,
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
    { name: 'Crocin Advance 500', genericName: 'Paracetamol', composition: 'Paracetamol', manufacturer: 'GSK', strength: '500mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 3000, description: 'Fever & pain relief' },
    { name: 'Dolo 650', genericName: 'Paracetamol', composition: 'Paracetamol', manufacturer: 'Micro Labs', strength: '650mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 3500, description: 'Fever reducer & painkiller' },
    { name: 'Azithral 500', genericName: 'Azithromycin', composition: 'Azithromycin', manufacturer: 'Alembic', strength: '500mg', form: 'tablet', packSize: '5 tablets', category: 'antibiotic', prescriptionRequired: true, schedule: 'H', mrp: 12000, description: 'Antibacterial (Rx required)' },
    { name: 'Augmentin 625', genericName: 'Amoxicillin + Clavulanate', composition: 'Amoxicillin + Clavulanic Acid', manufacturer: 'GSK', strength: '625mg', form: 'tablet', packSize: '6 tablets', category: 'antibiotic', prescriptionRequired: true, schedule: 'H', mrp: 18000, description: 'Antibiotic combination (Rx required)' },
    { name: 'Glycomet 500', genericName: 'Metformin', composition: 'Metformin Hydrochloride', manufacturer: 'USV', strength: '500mg', form: 'tablet', packSize: '20 tablets', category: 'antidiabetic', prescriptionRequired: true, schedule: 'H', mrp: 9000, description: 'For Type-2 diabetes (Rx required)' },
    { name: 'Telma 40', genericName: 'Telmisartan', composition: 'Telmisartan', manufacturer: 'Glenmark', strength: '40mg', form: 'tablet', packSize: '10 tablets', category: 'antihypertensive', prescriptionRequired: true, schedule: 'H', mrp: 11000, description: 'For high BP (Rx required)' },
    { name: 'Amlong A', genericName: 'Amlodipine + Atenolol', composition: 'Amlodipine 5mg + Atenolol 50mg', manufacturer: 'Micro Labs', strength: '5mg+50mg', form: 'tablet', packSize: '15 tablets', category: 'antihypertensive', prescriptionRequired: true, schedule: 'H', mrp: 8500, description: 'Antihypertensive combo' },
    { name: 'Pantop D', genericName: 'Pantoprazole + Domperidone', composition: 'Pantoprazole 40mg + Domperidone 10mg', manufacturer: 'Aristo', strength: '40mg+10mg', form: 'capsule', packSize: '15 capsules', category: 'antacid', prescriptionRequired: true, schedule: 'H1', mrp: 12000, description: 'For acidity & reflux' },
    { name: 'Cetzine 10', genericName: 'Cetirizine', composition: 'Cetirizine', manufacturer: 'Dr Reddys', strength: '10mg', form: 'tablet', packSize: '10 tablets', category: 'antiallergic', prescriptionRequired: false, schedule: 'OTC', mrp: 2500, description: 'Antiallergic / cold relief' },
    { name: 'Shelcal 500', genericName: 'Calcium + Vitamin D3', composition: 'Calcium Carbonate + Vitamin D3', manufacturer: 'Torrent', strength: '500mg', form: 'tablet', packSize: '15 tablets', category: 'supplement', prescriptionRequired: false, schedule: 'OTC', mrp: 6500, description: 'Calcium & vitamin supplement' },
    { name: 'Cremalax', genericName: 'Bisacodyl', composition: 'Bisacodyl', manufacturer: 'Sun Pharma', strength: '10mg', form: 'tablet', packSize: '10 tablets', category: 'laxative', prescriptionRequired: false, schedule: 'OTC', mrp: 1800, description: 'For constipation' },
    { name: 'Volini Spray', genericName: 'Diclofenac (topical)', composition: 'Diclofenac Diethylamine', manufacturer: 'Sun Pharma', strength: '1% w/v', form: 'spray', packSize: '50 ml', category: 'analgesic', prescriptionRequired: false, schedule: 'OTC', mrp: 22000, description: 'Pain relief spray' },
    { name: 'Brufen 400', genericName: 'Ibuprofen', composition: 'Ibuprofen', manufacturer: 'Abbott', strength: '400mg', form: 'tablet', packSize: '15 tablets', category: 'analgesic', prescriptionRequired: true, schedule: 'H1', mrp: 5500, description: 'Pain & inflammation' },
    { name: 'Becosules', genericName: 'B-Complex', composition: 'Vitamin B Complex', manufacturer: 'Pfizer', strength: 'multivitamin', form: 'capsule', packSize: '15 capsules', category: 'supplement', prescriptionRequired: false, schedule: 'OTC', mrp: 3500, description: 'Vitamin B complex' },
    { name: 'Insugen 100', genericName: 'Human Insulin', composition: 'Insulin (rDNA)', manufacturer: 'Biocon', strength: '100 IU/ml', form: 'injection', packSize: '10 ml vial', category: 'antidiabetic', prescriptionRequired: true, schedule: 'H', mrp: 28000, description: 'Insulin for diabetes (Rx required)' },
    { name: 'Asthalin Inhaler', genericName: 'Salbutamol', composition: 'Salbutamol', manufacturer: 'Cipla', strength: '100mcg', form: 'inhaler', packSize: '200 metered doses', category: 'respiratory', prescriptionRequired: true, schedule: 'H', mrp: 17500, description: 'For asthma (Rx required)' },
  ]

  const medicineRecords = await Promise.all(
    meds.map((m) => db.medicine.create({ data: m as any }))
  )

  // ---------- INVENTORY ----------
  // Pharmacy 1 (Carewell) - well stocked
  const inv1Data = [
    { medicineIdx: 0, qty: 50, mrp: 3000, sp: 3000, status: 'AVAILABLE' },
    { medicineIdx: 1, qty: 40, mrp: 3500, sp: 3500, status: 'AVAILABLE' },
    { medicineIdx: 2, qty: 15, mrp: 12000, sp: 12000, status: 'AVAILABLE' },
    { medicineIdx: 3, qty: 8, mrp: 18000, sp: 18000, status: 'LIMITED' },
    { medicineIdx: 5, qty: 20, mrp: 11000, sp: 11000, status: 'AVAILABLE' },
    { medicineIdx: 7, qty: 30, mrp: 12000, sp: 12000, status: 'AVAILABLE' },
    { medicineIdx: 8, qty: 60, mrp: 2500, sp: 2500, status: 'AVAILABLE' },
    { medicineIdx: 12, qty: 25, mrp: 5500, sp: 5500, status: 'AVAILABLE' },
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
    { medicineIdx: 0, qty: 30, mrp: 3000, sp: 3000, status: 'AVAILABLE' },
    { medicineIdx: 1, qty: 60, mrp: 3500, sp: 3400, status: 'AVAILABLE' },
    { medicineIdx: 4, qty: 25, mrp: 9000, sp: 9000, status: 'AVAILABLE' },
    { medicineIdx: 6, qty: 12, mrp: 8500, sp: 8500, status: 'LIMITED' },
    { medicineIdx: 9, qty: 40, mrp: 6500, sp: 6400, status: 'AVAILABLE' },
    { medicineIdx: 13, qty: 35, mrp: 3500, sp: 3500, status: 'AVAILABLE' },
    { medicineIdx: 14, qty: 5, mrp: 28000, sp: 28000, status: 'LIMITED' },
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
    { medicineIdx: 1, qty: 20, mrp: 3500, sp: 3600, status: 'AVAILABLE' },
    { medicineIdx: 10, qty: 25, mrp: 1800, sp: 1800, status: 'AVAILABLE' },
    { medicineIdx: 11, qty: 10, mrp: 22000, sp: 22000, status: 'AVAILABLE' },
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
      medicineTotal: 22000,
      deliveryFee: 3000,
      platformFee: 1000,
      taxAmount: 1200,
      totalAmount: 27200,
      prescriptionId: prescription.id,
      deliveryAddress: '12 Gandhi Nagar, Sector 4, Delhi',
      deliveryPincode: '110001',
      items: {
        create: [
          { medicineId: medicineRecords[5].id, medicineName: 'Telma 40', quantity: 1, price: 11000, mrp: 11000 },
          { medicineId: medicineRecords[8].id, medicineName: 'Cetzine 10', quantity: 4, price: 2500, mrp: 2500 },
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
        create: { amount: 27200, method: 'UPI', status: 'SUCCESS', transactionId: 'UPI-7283782732' },
      },
      delivery: {
        create: { partnerId: deliveryUser.id, partnerName: 'Rajesh Kumar', partnerPhone: '9988776655', status: 'DELIVERED', etaMinutes: 90, otp: '4821' },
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
      medicineTotal: 9000,
      deliveryFee: 3000,
      platformFee: 1000,
      taxAmount: 500,
      totalAmount: 13500,
      deliveryAddress: '12 Gandhi Nagar, Sector 4, Delhi',
      deliveryPincode: '110001',
      items: {
        create: [
          { medicineId: medicineRecords[4].id, medicineName: 'Glycomet 500', quantity: 1, price: 9000, mrp: 9000 },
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
        create: { amount: 13500, method: 'CARD', status: 'SUCCESS', transactionId: 'CARD-88237326' },
      },
      delivery: {
        create: { partnerId: deliveryUser.id, partnerName: 'Rajesh Kumar', partnerPhone: '9988776655', status: 'IN_TRANSIT', etaMinutes: 35, otp: '9210' },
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
          { pharmacyId: pharmacy1.id, status: 'AVAILABLE', quantity: 8, price: 18000, pickupTime: 'Within 30 min', deliveryTime: '60 min', notes: 'In stock' },
          { pharmacyId: pharmacy2.id, status: 'CAN_SOURCE', quantity: 1, price: 19500, pickupTime: 'Tomorrow 11 AM', deliveryTime: 'Tomorrow 1 PM', notes: 'Will source from distributor' },
        ],
      },
    },
  })

  // ---------- LABS ----------
  const lab1 = await db.lab.create({
    data: {
      userId: labAdminUser.id,
      name: 'ThyroCare Diagnostics',
      ownerName: 'Dr. Anil Kapoor',
      address: 'A-15, Green Park Main Market',
      pincode: '110016',
      city: 'Delhi',
      state: 'Delhi',
      latitude: 28.5535,
      longitude: 77.211,
      licenseNumber: 'LAB-DL-2023-0098',
      operatingHours: '7:00 AM - 8:00 PM',
      serviceRadiusKm: 15,
      homeCollection: true,
      rating: 4.6,
      verificationStatus: 'APPROVED',
      verifiedAt: new Date(),
    },
  })

  const lab2 = await db.lab.create({
    data: {
      name: 'Sahyadri Path Labs',
      ownerName: 'Dr. Meera Joshi',
      address: 'Shivaji Nagar, FC Road',
      pincode: '411005',
      city: 'Pune',
      state: 'Maharashtra',
      latitude: 18.5293,
      longitude: 73.856,
      licenseNumber: 'LAB-MH-2023-0455',
      operatingHours: '8:00 AM - 9:00 PM',
      serviceRadiusKm: 12,
      homeCollection: true,
      rating: 4.3,
      verificationStatus: 'PENDING',
    },
  })

  const labTestsData = [
    { name: 'Complete Blood Count (CBC)', category: 'hematology', description: 'Counts RBC, WBC, platelets, hemoglobin', price: 35000, fastingRequired: false, reportTime: 'Same day', sampleType: 'blood' },
    { name: 'HbA1c (Glycated Hemoglobin)', category: 'biochemistry', description: '3-month average blood glucose control', price: 50000, fastingRequired: false, reportTime: '24 hours', sampleType: 'blood' },
    { name: 'Lipid Profile', category: 'biochemistry', description: 'Cholesterol, HDL, LDL, triglycerides', price: 60000, fastingRequired: true, reportTime: '24 hours', sampleType: 'blood' },
    { name: 'Liver Function Test (LFT)', category: 'biochemistry', description: 'ALT, AST, bilirubin, albumin, GGT', price: 70000, fastingRequired: true, reportTime: '24 hours', sampleType: 'blood' },
    { name: 'Kidney Function Test (KFT)', category: 'biochemistry', description: 'Urea, creatinine, electrolytes, eGFR', price: 65000, fastingRequired: false, reportTime: '24 hours', sampleType: 'blood' },
    { name: 'Thyroid Panel (T3/T4/TSH)', category: 'endocrinology', description: 'Thyroid hormone balance', price: 75000, fastingRequired: false, reportTime: '24 hours', sampleType: 'blood' },
    { name: 'Vitamin D (25-OH)', category: 'endocrinology', description: 'Vitamin D3 level', price: 120000, fastingRequired: false, reportTime: '48 hours', sampleType: 'blood' },
    { name: 'Blood Group (ABO + Rh)', category: 'hematology', description: 'Blood typing & Rh factor', price: 15000, fastingRequired: false, reportTime: 'Same day', sampleType: 'blood' },
  ]
  const labTests = await Promise.all(
    labTestsData.map((t) => db.labTest.create({ data: { labId: lab1.id, ...t } as any }))
  )

  // Sample lab order (booked by patient, REPORT_READY so download link is demonstrable)
  await db.labOrder.create({
    data: {
      orderCode: 'LAB-100001',
      patientId: patient.id,
      labId: lab1.id,
      testId: labTests[1].id, // HbA1c
      status: 'REPORT_READY',
      scheduledAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      homeCollection: true,
      address: '12 Gandhi Nagar, Sector 4, Delhi',
      pincode: '110001',
      price: 50000,
      paymentStatus: 'PAID',
      reportUrl: 'https://example.com/lab-reports/LAB-100001.pdf',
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

  // ---------- REVIEWS ----------
  // Reviews: one per (user, order, targetType) — Review has @@unique on that
  // triple, so a second pharmacy review bound to the same order crashes P2002.
  await db.review.createMany({
    data: [
      // Carewell Pharmacy (4 reviews)
      { userId: patientUser.id, targetType: 'PHARMACY', targetId: pharmacy1.id, rating: 5, title: 'Fast delivery, genuine medicines', comment: 'Ordered Telma 40 in the morning and got it by afternoon. Medicines were sealed and within expiry. Highly recommend Carewell.', orderId: order1.id },
      // MediPlus Pharmacy (2 reviews)
      { userId: patientUser.id, targetType: 'PHARMACY', targetId: pharmacy2.id, rating: 4, title: '24x7 service is a lifesaver', comment: 'Needed an emergency antibiotic at 2am and MediPlus delivered. Slight price premium but worth it.', orderId: order2.id },
      // Dr. Priya Mehra (3 reviews)
      { userId: patientUser.id, targetType: 'DOCTOR', targetId: doctor.id, rating: 5, title: 'Excellent consultation', comment: 'Dr. Mehra was patient, listened to all my concerns, and explained the medicines clearly. The video call quality was great.' },
      { userId: patientUser.id, targetType: 'DOCTOR', targetId: doctor.id, rating: 4, title: 'Knowledgeable doctor', comment: 'Good consultation. Would have liked a bit more time but the prescription was thorough.' },
      { userId: patientUser.id, targetType: 'DOCTOR', targetId: doctor.id, rating: 5, title: 'Best physician in the area', comment: 'I have been consulting Dr. Mehra for 2 years for my BP and diabetes. Very consistent and caring.' },
    ],
  })

  // Recompute ratings on pharmacies + doctor from seeded reviews
  const updateRating = async (targetType: string, targetId: string) => {
    const agg = await db.review.aggregate({
      where: { targetType, targetId, hidden: false },
      _avg: { rating: true },
    })
    const avg = agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : 0
    if (targetType === 'PHARMACY') await db.pharmacy.update({ where: { id: targetId }, data: { rating: avg } })
    if (targetType === 'DOCTOR') await db.doctor.update({ where: { id: targetId }, data: { rating: avg } })
    if (targetType === 'LAB') await db.lab.update({ where: { id: targetId }, data: { rating: avg } })
  }
  await Promise.all([
    updateRating('PHARMACY', pharmacy1.id),
    updateRating('PHARMACY', pharmacy2.id),
    updateRating('DOCTOR', doctor.id),
  ])

  // ---------- SUPPORT TICKETS ----------
  // Sample support tickets with messages
  const ticket1 = await db.supportTicket.create({
    data: {
      userId: patientUser.id,
      category: 'ORDER',
      subject: 'Order ORD-100002 delayed — still not delivered',
      description: 'My order was supposed to arrive ~35 min ago but the delivery partner is not picking up the phone. Order code ORD-100002.',
      status: 'IN_PROGRESS',
      priority: 'NORMAL',
      orderId: order2.id,
      messages: {
        create: [
          { senderId: patientUser.id, senderRole: 'USER', content: 'My order was supposed to arrive ~35 min ago but the delivery partner is not picking up the phone. Order code ORD-100002.' },
          { senderId: adminUser.id, senderRole: 'AGENT', content: 'Hi Rahul, we apologise for the delay. We have contacted the delivery partner and your order should arrive within 20 minutes. We will keep you updated.' },
        ],
      },
    },
  })

  const ticket2 = await db.supportTicket.create({
    data: {
      userId: patientUser.id,
      category: 'REFUND',
      subject: 'Refund for cancelled order',
      description: 'I cancelled an order last week but have not received the refund yet. Please check.',
      status: 'OPEN',
      priority: 'NORMAL',
      messages: {
        create: [
          { senderId: patientUser.id, senderRole: 'USER', content: 'I cancelled an order last week but have not received the refund yet. Please check.' },
        ],
      },
    },
  })

  const ticket3 = await db.supportTicket.create({
    data: {
      userId: patientUser.id,
      category: 'PRESCRIPTION',
      subject: 'Cannot upload prescription image',
      description: 'When I try to upload a prescription photo, it just shows "Uploading…" forever. Tried with two different files.',
      status: 'RESOLVED',
      priority: 'HIGH',
      messages: {
        create: [
          { senderId: patientUser.id, senderRole: 'USER', content: 'When I try to upload a prescription photo, it just shows "Uploading…" forever. Tried with two different files.' },
          { senderId: adminUser.id, senderRole: 'AGENT', content: 'We had a temporary issue with our image service. It should work now. Please try again and let us know if the problem persists.' },
          { senderId: patientUser.id, senderRole: 'USER', content: 'Worked, thank you!' },
        ],
      },
    },
  })

  await db.auditLog.createMany({
    data: [
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'SUPPORT_TICKET_CREATED', resourceType: 'SupportTicket', resourceId: ticket1.id, metadata: JSON.stringify({ category: 'ORDER', subject: ticket1.subject }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'SUPPORT_TICKET_CREATED', resourceType: 'SupportTicket', resourceId: ticket2.id, metadata: JSON.stringify({ category: 'REFUND', subject: ticket2.subject }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'SUPPORT_TICKET_CREATED', resourceType: 'SupportTicket', resourceId: ticket3.id, metadata: JSON.stringify({ category: 'PRESCRIPTION', subject: ticket3.subject }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'REVIEW_CREATED', resourceType: 'Review', metadata: JSON.stringify({ targetType: 'PHARMACY', targetId: pharmacy1.id, rating: 5 }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'REVIEW_CREATED', resourceType: 'Review', metadata: JSON.stringify({ targetType: 'DOCTOR', targetId: doctor.id, rating: 5 }) },
    ],
  })

  // ---------- CONSENTS ----------
  // Patient grants consent to doctor (HEALTH_RECORDS, 1 year) and to a family member (PRESCRIPTIONS, no expiry)
  await db.consent.create({
    data: {
      patientId: patient.id,
      granteeId: doctor.id,
      granteeType: 'DOCTOR',
      scope: 'HEALTH_RECORDS',
      grantedAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      expiresAt: new Date(Date.now() + 335 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE',
    },
  })
  // Family member consent (use Suresh Sharma — second family member)
  const fmSuresh = await db.familyMember.findFirst({ where: { patientId: patient.id, name: 'Suresh Sharma' } })
  if (fmSuresh) {
    await db.consent.create({
      data: {
        patientId: patient.id,
        granteeId: fmSuresh.id,
        granteeType: 'FAMILY_MEMBER',
        scope: 'PRESCRIPTIONS',
        grantedAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
        expiresAt: null,
        status: 'ACTIVE',
      },
    })
  }
  // Pharmacy consent (Carewell) — ALL scope, expires in 6 months
  await db.consent.create({
    data: {
      patientId: patient.id,
      granteeId: pharmacy1.id,
      granteeType: 'PHARMACY',
      scope: 'ALL',
      grantedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
      status: 'ACTIVE',
    },
  })
  // A revoked consent for demonstration
  await db.consent.create({
    data: {
      patientId: patient.id,
      granteeId: pharmacy2.id,
      granteeType: 'PHARMACY',
      scope: 'PRESCRIPTIONS',
      grantedAt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
      expiresAt: null,
      revokedAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      status: 'REVOKED',
    },
  })

  // ---------- COUPONS ----------
  const couponNow = new Date()
  const inSixMonths = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)
  await db.coupon.createMany({
    data: [
      {
        code: 'SWASTH10',
        description: '10% off — new users only',
        type: 'PERCENTAGE',
        value: 10,
        maxDiscount: 20000,
        minOrder: 0,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 1000,
        perUserLimit: 1,
        active: true,
        category: 'NEW_USER',
      },
      {
        code: 'FLAT50',
        description: 'Flat ₹50 off on orders above ₹300',
        type: 'FLAT',
        value: 5000,
        maxDiscount: null,
        minOrder: 30000,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 500,
        perUserLimit: 1,
        active: true,
        category: 'GENERAL',
      },
      {
        code: 'FREEDELIVERY',
        description: 'Free home delivery on any order',
        type: 'FREE_DELIVERY',
        value: 0,
        maxDiscount: null,
        minOrder: 0,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 2000,
        perUserLimit: 5,
        active: true,
        category: 'DELIVERY',
      },
      {
        code: 'PHARMA15',
        description: '15% off at Carewell Pharmacy',
        type: 'PERCENTAGE',
        value: 15,
        maxDiscount: 30000,
        minOrder: 20000,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 200,
        perUserLimit: 3,
        active: true,
        pharmacyId: pharmacy1.id,
        category: 'GENERAL',
      },
      {
        code: 'REFERRAL25',
        description: '₹25 off — referral reward',
        type: 'FLAT',
        value: 2500,
        maxDiscount: null,
        minOrder: 0,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 10000,
        perUserLimit: 1,
        active: true,
        category: 'REFERRAL',
      },
      {
        code: 'WELCOME100',
        description: '₹100 off on your first order above ₹500',
        type: 'FLAT',
        value: 10000,
        maxDiscount: null,
        minOrder: 50000,
        validFrom: couponNow,
        validUntil: inSixMonths,
        usageLimit: 500,
        perUserLimit: 1,
        active: true,
        category: 'NEW_USER',
      },
    ],
  })

  // ---------- REFERRALS ----------
  // Pre-seed a referral code for the patient user so they can start referring.
  await db.referral.create({
    data: {
      code: 'SWASTHRAH1',
      referrerId: patientUser.id,
      status: 'PENDING',
      rewardAmount: 5000,
    },
  })

  await db.auditLog.createMany({
    data: [
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'CONSENT_GRANTED', resourceType: 'Consent', metadata: JSON.stringify({ granteeType: 'DOCTOR', granteeId: doctor.id, scope: 'HEALTH_RECORDS' }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'CONSENT_GRANTED', resourceType: 'Consent', metadata: JSON.stringify({ granteeType: 'PHARMACY', granteeId: pharmacy1.id, scope: 'ALL' }) },
      { actorId: patientUser.id, actorRole: 'PATIENT', action: 'CONSENT_REVOKED', resourceType: 'Consent', metadata: JSON.stringify({ granteeType: 'PHARMACY', granteeId: pharmacy2.id, scope: 'PRESCRIPTIONS' }) },
    ],
  })

  console.log('✅ Seed completed')
  console.log(`  - Users: 8 (patient, 3 pharmacy admins, doctor, admin, delivery partner, lab admin)`)
  console.log(`  - Pharmacies: 4 (2 approved, 2 pending)`)
  console.log(`  - Medicines: ${medicineRecords.length}`)
  console.log(`  - Inventory records created`)
  console.log(`  - Sample orders: 2`)
  console.log(`  - Sample medicine request with responses`)
  console.log(`  - Labs: 2 (1 approved, 1 pending) + 8 lab tests + 1 sample lab order`)
  console.log(`  - Reviews: 5 (2 pharmacy + 3 doctor) — ratings recomputed`)
  console.log(`  - Support tickets: 3 (1 IN_PROGRESS, 1 OPEN, 1 RESOLVED) with messages`)
  console.log(`  - Consents: 4 (3 active, 1 revoked)`)
  console.log(`  - Coupons: 6 (SWASTH10, FLAT50, FREEDELIVERY, PHARMA15, REFERRAL25, WELCOME100)`)
  console.log(`  - Referral code seeded for patient (SWASTHRAH1)`)
  console.log(`  - Notifications & audit logs seeded`)

  console.log('\n📋 Demo login accounts (password from SEED_DEMO_PASSWORD; dev-only default on local DBs only):')
  console.log('  Patient:   rahul@example.com')
  console.log('  Pharmacy:   pharmacy@carewell.in')
  console.log('  Doctor:     doctor@mehraclinic.in')
  console.log('  Delivery:   delivery@swasth.in')
  console.log('  Lab:        lab@swasth.in')
  console.log('  Admin:      admin@swasth.in')
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
