// Bulk-generate AI product images for medicines without imageUrl.
//
// Usage:
//   bun run scripts/generate-medicine-images.ts [--limit=20] [--dryRun]
//
// Calls the z-ai-web-dev-sdk directly (server-side only) to generate
// images and updates each medicine's imageUrl in the database.
//
// NB: This script does NOT call the API route — it talks to the SDK
// directly for batch efficiency. The API route
// (/api/v1/medicines/[id]/image) is the per-medicine equivalent that
// the admin UI uses on a per-row "Generate image" button.

import { db } from '../src/lib/db'
import { writeFile, mkdir } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'

interface Args {
  limit?: number
  dryRun?: boolean
}

function parseArgs(): Args {
  const args: Args = {}
  for (const a of process.argv.slice(2)) {
    if (a.startsWith('--limit=')) args.limit = parseInt(a.slice(8), 10)
    if (a === '--dryRun') args.dryRun = true
  }
  return args
}

async function generateFor(medicine: any): Promise<string | null> {
  const promptParts = ['Pharmaceutical product packaging for', medicine.name]
  if (medicine.form) promptParts.push(medicine.form)
  if (medicine.strength) promptParts.push(medicine.strength)
  if (medicine.manufacturer) promptParts.push(`${medicine.manufacturer} brand`)
  promptParts.push(
    'clean medical product photography on white background, professional packaging, high quality, detailed'
  )
  const prompt = promptParts.join(', ')

  // Skip the network call if dryRun
  if (parseArgs().dryRun) {
    console.log(`[dry-run] would generate for ${medicine.name} (id=${medicine.id})`)
    return null
  }

  const ZAI = (await import('z-ai-web-dev-sdk')).default
  const zai = await ZAI.create()
  const response = await zai.images.generations.create({
    prompt,
    size: '1024x1024',
  })
  const base64 = response?.data?.[0]?.base64
  if (!base64) throw new Error('No image returned from AI')

  // Save the image to /public/generated/medicines/{id}.png
  const dir = path.join(process.cwd(), 'public', 'generated', 'medicines')
  await mkdir(dir, { recursive: true })
  const fileHash = crypto.createHash('md5').update(prompt).digest('hex').slice(0, 8)
  const filename = `${medicine.id}-${fileHash}.png`
  const filepath = path.join(dir, filename)
  await writeFile(filepath, Buffer.from(base64, 'base64'))
  return `/generated/medicines/${filename}`
}

const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0', 'host.docker.internal', 'db', 'postgres'])
function assertWriteTargetAllowed(dryRun: boolean) {
  if (dryRun) return // read-only plan, writes nothing
  if (process.env.NODE_ENV === 'production') {
    throw new Error('generate-medicine-images refuses to write with NODE_ENV=production')
  }
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL || ''
  if (!url) return // db layer will fail on its own; no remote target configured
  let host = ''
  try { host = new URL(url).hostname.toLowerCase() } catch { throw new Error('generate-medicine-images refuses: DATABASE_URL is not a parseable URL') }
  if (/prod/i.test(host)) throw new Error('generate-medicine-images refuses a production-looking database host')
  if (!LOCAL_DB_HOSTS.has(host) && process.env.ALLOW_GENERATE_MEDICINE_IMAGES_NONLOCAL !== 'true') {
    throw new Error(
      'generate-medicine-images refuses a non-local database host by default. For a STAGING database only, ' +
        're-run with ALLOW_GENERATE_MEDICINE_IMAGES_NONLOCAL=true after confirming it is not production.'
    )
  }
}

async function main() {
  const args = parseArgs()
  const limit = args.limit ?? 20
  if (!Number.isFinite(limit) || limit <= 0) throw new Error('--limit must be a positive number')
  assertWriteTargetAllowed(!!args.dryRun)
  console.log(`🖼️  Generating medicine images (limit: ${limit}, dryRun: ${!!args.dryRun})`)

  const medicines = await db.medicine.findMany({
    where: { imageUrl: null },
    take: limit,
    orderBy: { name: 'asc' },
  })

  if (medicines.length === 0) {
    console.log('✅ All medicines already have images. Nothing to do.')
    return
  }
  console.log(`Found ${medicines.length} medicines without images.`)

  let success = 0
  let failed = 0
  for (const m of medicines) {
    try {
      const imageUrl = await generateFor(m)
      if (imageUrl) {
        await db.medicine.update({ where: { id: m.id }, data: { imageUrl } })
        await db.auditLog.create({
          data: {
            actorId: null,
            actorRole: 'SYSTEM',
            action: 'MEDICINE_IMAGE_GENERATED',
            resourceType: 'Medicine',
            resourceId: m.id,
            metadata: JSON.stringify({ script: true, imageUrl }),
          },
        })
        console.log(`✓ ${m.name} → ${imageUrl}`)
      }
      success += 1
    } catch (e: any) {
      console.error(`✗ ${m.name} — ${e?.message}`)
      failed += 1
    }
    // Be polite to the AI rate limiter
    await new Promise((r) => setTimeout(r, 800))
  }

  console.log(`\nDone. Success: ${success}, Failed: ${failed}`)
}

main()
  .catch((e) => {
    console.error('❌ Script failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await db.$disconnect()
  })
