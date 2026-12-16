// Seed-scale data generator for load testing (90-day partition F).
//
// Generates pharmacies / medicines / inventory / patients / orders at
// load-test scale via Prisma so k6 scenarios (load/) hit realistic data
// volumes. All rows are clearly marked: names prefixed "SEED-SCALE",
// emails seed-scale+…@example.invalid, order codes SEEDSCALE-… .
//
// SAFETY (all must hold to write):
//   - dry-run by default: prints the plan, writes nothing
//   - --apply flag required to write
//   - ALLOW_SEED_SCALE=true env required to write
//   - refuses when NODE_ENV=production
//   - refuses non-local database hosts (remote staging needs the extra
//     ALLOW_SEED_SCALE_NONLOCAL=true opt-in; prod-looking targets always refused)
// Idempotent-ish: existing SEED-SCALE rows are counted and only the
// shortfall is created, so re-running tops up instead of duplicating.
//
// Usage:
//   bun scripts/seed-scale.ts [--pharmacies=500] [--medicines=2000]
//       [--patients=1000] [--orders=5000] [--inventory-per-pharmacy=20]
//       [--lat=26.8467] [--lng=80.9462] [--apply]

// Prisma is imported lazily in the --apply path so --dry-run works
// even where the Prisma client has not been generated.

interface Args {
  pharmacies: number
  medicines: number
  patients: number
  orders: number
  inventoryPerPharmacy: number
  lat: number
  lng: number
  apply: boolean
}

function parseArgs(argv: string[]): Args {
  const get = (name: string, fallback: number) => {
    const hit = argv.find((a) => a.startsWith(`--${name}=`))
    if (!hit) return fallback
    const n = Number(hit.split('=')[1])
    if (!Number.isFinite(n) || n < 0) throw new Error(`--${name} must be a non-negative number`)
    return n
  }
  return {
    pharmacies: Math.trunc(get('pharmacies', 500)),
    medicines: Math.trunc(get('medicines', 2000)),
    patients: Math.trunc(get('patients', 1000)),
    orders: Math.trunc(get('orders', 5000)),
    inventoryPerPharmacy: Math.trunc(get('inventory-per-pharmacy', 20)),
    lat: get('lat', 26.8467),
    lng: get('lng', 80.9462),
    apply: argv.includes('--apply'),
  }
}

// Deterministic PRNG (mulberry32) so seed shape is reproducible.
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MEDICINE_BASES = [
  'Paracetamol', 'Dolo', 'Cetirizine', 'Amoxicillin', 'Omeprazole',
  'Metformin', 'Azithromycin', 'Ibuprofen', 'ORS', 'Vitamin D3',
  'Amlodipine', 'Atorvastatin', 'Losartan', 'Pantoprazole', 'Domperidone',
]
const CITIES = ['Lucknow', 'Kanpur', 'Varanasi', 'Gorakhpur', 'Prayagraj', 'Agra', 'Meerut', 'Bareilly']
const ORDER_STATUSES = ['DELIVERED', 'DELIVERED', 'DELIVERED', 'CONFIRMED', 'OUT_FOR_DELIVERY', 'CANCELLED']

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal', 'db', 'postgres'])
function guard(args: Args) {
  if (!args.apply) return // dry-run never writes
  if (process.env.NODE_ENV === 'production') {
    throw new Error('seed-scale refuses to run with NODE_ENV=production')
  }
  if (process.env.ALLOW_SEED_SCALE !== 'true') {
    throw new Error('seed-scale --apply requires ALLOW_SEED_SCALE=true (staging only)')
  }
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL || ''
  if (!url) throw new Error('DATABASE_URL is not set')
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch { throw new Error('seed-scale refuses: DATABASE_URL is not a parseable URL') }
  if (/prod/i.test(host) || /prod/i.test(new URL(url).pathname)) {
    throw new Error('seed-scale refuses: database target looks like production')
  }
  // A remote (Neon/Render) URL without "prod" in it is still not local:
  // refuse non-local targets unless explicitly opted in for staging.
  if (!LOCAL_DB_HOSTS.has(host) && process.env.ALLOW_SEED_SCALE_NONLOCAL !== 'true') {
    throw new Error(
      'seed-scale refuses a non-local database host by default. For a STAGING database only, ' +
        're-run with ALLOW_SEED_SCALE_NONLOCAL=true after confirming it is not production.'
    )
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  guard(args)
  const rand = rng(42)
  const jitter = (spreadKm: number) => ((rand() - 0.5) * 2 * spreadKm) / 111

  const plan = {
    pharmacies: args.pharmacies,
    medicines: args.medicines,
    patients: args.patients,
    orders: args.orders,
    inventoryRows: args.pharmacies * args.inventoryPerPharmacy,
    centre: { lat: args.lat, lng: args.lng },
  }
  console.log(args.apply ? 'APPLYING seed-scale plan:' : 'DRY-RUN seed-scale plan (no writes):')
  console.log(JSON.stringify(plan, null, 2))
  if (!args.apply) {
    console.log('Re-run with --apply and ALLOW_SEED_SCALE=true on staging to write.')
    return
  }

  const { PrismaClient } = (await import('@prisma/client')) as any
  const db = new PrismaClient()
  try {
    // ---- medicines (top up by SEED-SCALE name prefix) ----
    const existingMeds = await db.medicine.count({ where: { name: { startsWith: 'SEED-SCALE ' } } })
    const medsToCreate = Math.max(0, args.medicines - existingMeds)
    if (medsToCreate > 0) {
      await db.medicine.createMany({
        data: Array.from({ length: medsToCreate }, (_, i) => {
          const n = existingMeds + i
          const base = MEDICINE_BASES[n % MEDICINE_BASES.length]
          return {
            name: `SEED-SCALE ${base} ${n}`,
            genericName: base.toLowerCase(),
            composition: base,
            manufacturer: 'SeedScale Labs',
            strength: `${(n % 5 + 1) * 100}mg`,
            form: 'tablet',
            category: 'seed-scale',
            prescriptionRequired: n % 7 === 0,
            schedule: n % 7 === 0 ? 'H' : 'OTC',
            mrp: BigInt(2000 + (n % 200) * 50),
          }
        }),
      })
    }
    const medicines = await db.medicine.findMany({
      where: { name: { startsWith: 'SEED-SCALE ' } },
      select: { id: true, mrp: true },
      take: args.medicines,
    })

    // ---- pharmacies (APPROVED so geo/search/broadcast see them) ----
    const existingPharm = await db.pharmacy.count({ where: { name: { startsWith: 'SEED-SCALE ' } } })
    const pharmToCreate = Math.max(0, args.pharmacies - existingPharm)
    if (pharmToCreate > 0) {
      await db.pharmacy.createMany({
        data: Array.from({ length: pharmToCreate }, (_, i) => {
          const n = existingPharm + i
          return {
            name: `SEED-SCALE Pharmacy ${n}`,
            ownerName: `Seed Owner ${n}`,
            address: `${n} Seed Road`,
            pincode: '226001',
            city: CITIES[n % CITIES.length],
            state: 'Uttar Pradesh',
            latitude: args.lat + jitter(15),
            longitude: args.lng + jitter(15),
            serviceRadiusKm: 10,
            rating: 3.5 + rand() * 1.5,
            verificationStatus: 'APPROVED',
            verifiedAt: new Date(),
          }
        }),
      })
    }
    const pharmacies = await db.pharmacy.findMany({
      where: { name: { startsWith: 'SEED-SCALE ' } },
      select: { id: true },
      take: args.pharmacies,
    })

    // ---- inventory (unique per pharmacy+medicine; skipDuplicates) ----
    if (medicines.length && pharmacies.length && args.inventoryPerPharmacy > 0) {
      const rows: {
        pharmacyId: string
        medicineId: string
        quantity: number
        mrp: bigint
        sellingPrice: bigint
        availabilityStatus: string
      }[] = []
      for (const pharm of pharmacies) {
        for (let i = 0; i < args.inventoryPerPharmacy; i++) {
          const med = medicines[Math.floor(rand() * medicines.length)]
          const mrp = med.mrp ?? 5000n
          rows.push({
            pharmacyId: pharm.id,
            medicineId: med.id,
            quantity: Math.floor(rand() * 100),
            mrp,
            sellingPrice: (mrp * 90n) / 100n,
            availabilityStatus: 'AVAILABLE',
          })
        }
      }
      // Chunked createMany keeps single statements bounded at large scale.
      for (let i = 0; i < rows.length; i += 1000) {
        await db.inventory.createMany({ data: rows.slice(i, i + 1000), skipDuplicates: true })
      }
    }

    // ---- patients (user + patient profile) ----
    const existingUsers = await db.user.count({
      where: { email: { startsWith: 'seed-scale+' } },
    })
    const patientsToCreate = Math.max(0, args.patients - existingUsers)
    for (let i = 0; i < patientsToCreate; i++) {
      const n = existingUsers + i
      await db.user.create({
        data: {
          email: `seed-scale+${n}@example.invalid`,
          name: `Seed Patient ${n}`,
          role: 'PATIENT',
          isVerified: true,
          patient: {
            create: {
              city: CITIES[n % CITIES.length],
              state: 'Uttar Pradesh',
              pincode: '226001',
              latitude: args.lat + jitter(10),
              longitude: args.lng + jitter(10),
            },
          },
        },
      })
    }
    const patients = await db.patient.findMany({
      where: { user: { email: { startsWith: 'seed-scale+' } } },
      select: { id: true },
      take: args.patients,
    })

    // ---- orders (+ one item each; paise money) ----
    const existingOrders = await db.order.count({
      where: { orderCode: { startsWith: 'SEEDSCALE-' } },
    })
    const ordersToCreate = Math.max(0, args.orders - existingOrders)
    if (ordersToCreate > 0 && patients.length && pharmacies.length) {
      for (let i = 0; i < ordersToCreate; i++) {
        const n = existingOrders + i
        const total = BigInt(15000 + Math.floor(rand() * 85000))
        await db.order.create({
          data: {
            orderCode: `SEEDSCALE-${n}`,
            patientId: patients[Math.floor(rand() * patients.length)].id,
            pharmacyId: pharmacies[Math.floor(rand() * pharmacies.length)].id,
            status: ORDER_STATUSES[Math.floor(rand() * ORDER_STATUSES.length)],
            fulfilmentType: 'DELIVERY',
            medicineTotal: total,
            deliveryFee: 3000n,
            platformFee: 1000n,
            totalAmount: total + 4000n,
            items: {
              create: {
                medicineName: `SEED-SCALE ${MEDICINE_BASES[n % MEDICINE_BASES.length]}`,
                quantity: 1 + Math.floor(rand() * 3),
                price: total,
              },
            },
          },
        })
      }
    }

    console.log(
      `seed-scale done: medicines=${medicines.length} pharmacies=${pharmacies.length} ` +
        `patients=${patients.length} orders=${existingOrders + ordersToCreate} (target ${args.orders})`,
    )
    console.log('Cleanup: delete SEED-SCALE / seed-scale+ / SEEDSCALE- rows or reset staging DB.')
  } finally {
    await db.$disconnect()
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
