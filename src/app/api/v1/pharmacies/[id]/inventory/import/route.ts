import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, forbidden, sessionGate } from '@/lib/api'
import { relay, channels } from '@/lib/realtime'
import { ROLES } from '@/lib/constants'
import { toPaise } from '@/lib/money'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, validateInput } from '@/lib/validation'
import {
  MAX_CSV_BYTES, MAX_BATCH_CHARS, MAX_MEDICINE_NAME_CHARS,
  OPTIONAL_METADATA_COLS, canCreateCatalogueMedicine, checkCsvShape,
  decodeCsvBytes, detectImportMode, medicineEnrichmentUpdate,
  newMedicineData, parseBoundedPrice, parseBoundedQuantity,
  parseMedicineMetadata, validateCsvText,
  type ExistingMedicineFields, type MedicineMetadata,
} from '@/lib/inventory-import'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const postBodySchema = z.object({
  csvData: z.string().max(MAX_CSV_BYTES).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})

const getParamsSchema = z.object({
  id: idSchema,
})

const inventoryImportFormSchema = z.object({
  file: z.instanceof(File, { message: 'file field required (CSV)' }),
})


export const runtime = 'nodejs'

interface CsvRow {
  medicineName: string
  batchNumber: string
  expiryDate: string // YYYY-MM-DD
  quantity: number
  mrp: number
  sellingPrice: number
}

interface ParsedRow extends CsvRow {
  rowNumber: number
  errors: string[]
  metadata: MedicineMetadata
}

interface ImportResult {
  mode: 'inventory' | 'metadata'
  imported: number
  skipped: number
  errors: Array<{ row: number; message: string; data?: Partial<CsvRow> }>
  newMedicines: Array<{ id: string; name: string }>
  enrichedMedicines: number
  pendingMedicines: string[]
}

// RFC-4180-ish CSV parser: handles quoted fields, escaped quotes, CRLF/LF.
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += c
      }
    } else {
      if (c === '"') {
        inQuotes = true
      } else if (c === ',') {
        row.push(field)
        field = ''
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++
        row.push(field)
        field = ''
        if (row.some((x) => x.trim().length > 0)) rows.push(row)
        row = []
      } else {
        field += c
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some((x) => x.trim().length > 0)) rows.push(row)
  }
  return rows
}

const REQUIRED_COLS = ['medicineName', 'batchNumber', 'expiryDate', 'quantity', 'mrp', 'sellingPrice']
const ALL_COLS = [...REQUIRED_COLS, ...OPTIONAL_METADATA_COLS]
const ALL_COLS_LOWER = ALL_COLS.map((c) => c.toLowerCase())

type TemplateRow = CsvRow & MedicineMetadata

function rowsToCsv(rows: TemplateRow[]): string {
  const escape = (s: string) => `"${s.replace(/"/g, '""')}"`
  const header = ALL_COLS.join(',')
  const body = rows
    .map((r) => [
      escape(r.medicineName), escape(r.batchNumber), escape(r.expiryDate),
      String(r.quantity), String(r.mrp), String(r.sellingPrice),
      escape(r.genericName || ''), escape(r.composition || ''),
      escape(r.manufacturer || ''), escape(r.strength || ''),
      escape(r.form || ''), escape(r.packSize || ''), escape(r.category || ''),
      r.prescriptionRequired === undefined ? '' : String(r.prescriptionRequired),
      escape(r.schedule || ''),
    ].join(','))
    .join('\n')
  return `${header}\n${body}\n`
}

function validateRow(raw: Record<string, string>, rowNumber: number): ParsedRow {
  const errors: string[] = []
  const medicineName = (raw.medicineName || '').toString().trim()
  const batchNumber = (raw.batchNumber || '').toString().trim()
  const expiryDate = (raw.expiryDate || '').toString().trim()
  const qtyRaw = (raw.quantity || '').toString().trim()
  const mrpRaw = (raw.mrp || '').toString().trim()
  const sellRaw = (raw.sellingPrice || '').toString().trim()

  if (!medicineName) errors.push('medicineName is required')
  else if (medicineName.length > MAX_MEDICINE_NAME_CHARS) errors.push(`medicineName too long (max ${MAX_MEDICINE_NAME_CHARS})`)
  if (batchNumber.length > MAX_BATCH_CHARS) errors.push(`batchNumber too long (max ${MAX_BATCH_CHARS})`)
  if (!expiryDate) errors.push('expiryDate is required')
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push('expiryDate must be YYYY-MM-DD')
  else {
    const d = new Date(expiryDate + 'T00:00:00Z')
    if (Number.isNaN(d.getTime())) errors.push('expiryDate is not a valid date')
    else if (d.getTime() <= Date.now()) errors.push('expiryDate must be in the future')
  }

  const quantityParsed = parseBoundedQuantity(qtyRaw)
  if (quantityParsed === null) errors.push('quantity must be a non-negative integer within bounds')
  const quantity = quantityParsed ?? 0

  const mrpParsed = parseBoundedPrice(mrpRaw)
  if (mrpParsed === null) errors.push('mrp must be a positive amount within bounds')
  const mrp = mrpParsed ?? 0

  const sellingParsed = parseBoundedPrice(sellRaw)
  if (sellingParsed === null) errors.push('sellingPrice must be a positive amount within bounds')
  const sellingPrice = sellingParsed ?? 0

  if (sellingParsed !== null && mrpParsed !== null && sellingPrice > mrp) {
    errors.push('sellingPrice cannot exceed MRP')
  }

  const { metadata, errors: metadataErrors } = parseMedicineMetadata(raw)
  errors.push(...metadataErrors)

  return {
    medicineName,
    batchNumber,
    expiryDate,
    quantity,
    mrp,
    sellingPrice,
    rowNumber,
    errors,
    metadata,
  }
}

// Metadata-only rows carry no inventory fields; only the name and the
// optional metadata columns are validated. Inventory values are dummies
// that are never written in this mode.
function validateMetadataRow(raw: Record<string, string>, rowNumber: number): ParsedRow {
  const errors: string[] = []
  const medicineName = (raw.medicineName || '').toString().trim()
  if (!medicineName) errors.push('medicineName is required')
  else if (medicineName.length > MAX_MEDICINE_NAME_CHARS) errors.push(`medicineName too long (max ${MAX_MEDICINE_NAME_CHARS})`)
  const { metadata, errors: metadataErrors } = parseMedicineMetadata(raw)
  errors.push(...metadataErrors)
  return {
    medicineName, batchNumber: '', expiryDate: '', quantity: 0, mrp: 0,
    sellingPrice: 0, rowNumber, errors, metadata,
  }
}

// POST /api/v1/pharmacies/[id]/inventory/import
// CSV mrp/sellingPrice columns are RUPEES (human spreadsheet values) and
// are converted to paise on write — DB money is always paise.
// Accepts either multipart/form-data with `file` (a .csv) OR JSON body { csvData: string }.
// Returns { imported, skipped, errors, newMedicines }.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { getSession } = await import('@/lib/api')
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    return forbidden('You can only import inventory for your own pharmacy')
  }

  let csvText = ''
  const contentType = req.headers.get('content-type') || ''
  if (contentType.includes('multipart/form-data') || contentType.startsWith('multipart/')) {
    const form = await req.formData().catch(() => null)
    if (!form) return badRequest('Invalid form data')
    const parsedForm = validateInput(inventoryImportFormSchema, { file: form.get('file') })
    if (!parsedForm.ok) return parsedForm.response
    const file = form.get('file') as File | null
    if (!file) return badRequest('file field required (CSV)')
    if (file.size > MAX_CSV_BYTES) return badRequest(`CSV too large (max ${MAX_CSV_BYTES} bytes)`)
    // Shared validator (audit item 19): content sniff (strict UTF-8, no
    // binary/control bytes) + name/declared-type agreement, replacing the
    // old name/type-only check. Row/column bounds stay in inventory-import.
    const validated = await validateAndSanitiseUpload({
      buffer: Buffer.from(await file.arrayBuffer()),
      fileName: file.name,
      declaredContentType: file.type,
      maxBytes: MAX_CSV_BYTES,
      allowed: ['csv'],
    })
    if (!validated.ok) return badRequest('Only .csv files are allowed')
    const decoded = decodeCsvBytes(new Uint8Array(validated.upload.body))
    if (!decoded.ok) return badRequest(decoded.error)
    csvText = decoded.text
  } else {
    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    const checked = validateCsvText((body.csvData || '').toString())
    if (!checked.ok) return badRequest(checked.error)
    csvText = checked.text
  }
  if (!csvText.trim()) return badRequest('Empty CSV')

  const rows = parseCsv(csvText)
  if (rows.length < 2) return badRequest('CSV must contain a header row and at least one data row')
  const shapeError = checkCsvShape(rows)
  if (shapeError) return badRequest(shapeError)

  const headerCells = rows[0].map((h) => h.trim())
  // Full inventory header, or metadata-only (medicineName + metadata
  // columns, no inventory columns — enriches/creates catalogue medicines
  // with zero inventory writes). Mixed headers stay an error.
  const detected = detectImportMode(headerCells)
  if (detected.mode === 'invalid') return badRequest(detected.error)
  const mode = detected.mode
  const headerIdx: Record<string, number> = {}
  for (let i = 0; i < headerCells.length; i++) {
    const key = headerCells[i].toLowerCase()
    const idx = ALL_COLS_LOWER.indexOf(key)
    if (idx >= 0) headerIdx[ALL_COLS[idx]] = i
  }

  const result: ImportResult = {
    mode, imported: 0, skipped: 0, errors: [], newMedicines: [],
    enrichedMedicines: 0, pendingMedicines: [],
  }
  const valid: ParsedRow[] = []

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]
    const raw: Record<string, string> = {}
    for (const c of ALL_COLS) {
      const idx = headerIdx[c]
      if (idx !== undefined) raw[c] = (cells[idx] || '').toString().trim()
    }
    const parsed = mode === 'metadata' ? validateMetadataRow(raw, i + 1) : validateRow(raw, i + 1)
    if (parsed.errors.length > 0) {
      result.skipped += 1
      for (const e of parsed.errors) {
        result.errors.push({ row: parsed.rowNumber, message: e, data: { medicineName: parsed.medicineName } })
      }
    } else {
      valid.push(parsed)
    }
  }

  if (valid.length === 0) {
    return ok(result)
  }

  // Resolve medicines by name (case-insensitive). Create new Medicine records for
  // names not found — they will be flagged for admin review by appearing in
  // `newMedicines` so admins can enrich metadata (generic name, composition, etc.).
  //
  // Name matching is done case-insensitively in memory, so we query the existing names
  // (preserving case) and build a lowercase-keyed lookup map in memory.
  const namesLower = Array.from(new Set(valid.map((r) => r.medicineName.toLowerCase())))
  const existingMedicines = await db.medicine.findMany({
    where: { OR: namesLower.map((n) => ({ name: { equals: n, mode: 'insensitive' as const } })) },
    select: {
      id: true, name: true, genericName: true, composition: true,
      manufacturer: true, strength: true, form: true, packSize: true,
      category: true, prescriptionRequired: true, schedule: true,
    },
  })
  type MedRef = { id: string; name: string } & ExistingMedicineFields
  const nameToMed = new Map<string, MedRef>()
  for (const m of existingMedicines) nameToMed.set(m.name.toLowerCase(), m)

  // First-provided metadata per medicine name wins when a CSV repeats a
  // medicine across rows.
  const metadataByName = new Map<string, MedicineMetadata>()
  for (const r of valid) {
    const key = r.medicineName.toLowerCase()
    metadataByName.set(key, { ...r.metadata, ...metadataByName.get(key) })
  }

  const toCreate = namesLower.filter((n) => !nameToMed.has(n))
  // Global catalogue poisoning guard (HIGH 23): only a verified pharmacy
  // (or admin) may create Medicine rows. An unverified pharmacy's unknown
  // medicines become a pending catalogue request (audited below); those
  // rows are skipped, never imported against an invented medicine.
  const mayCreate = canCreateCatalogueMedicine({
    role: session.role,
    pharmacyVerificationStatus: (pharmacy as any).verificationStatus,
  })
  if (mayCreate) {
    for (const n of toCreate) {
      // No metadata => fail-closed creation (prescriptionRequired=true,
      // schedule=null) so UI/cart show Rx until enriched, instead of the
      // schema default false that made name-only rows look OTC.
      const created = await db.medicine.create({
        data: newMedicineData(
          valid.find((r) => r.medicineName.toLowerCase() === n)!.medicineName,
          metadataByName.get(n) || {},
        ),
      })
      nameToMed.set(n, { id: created.id, name: created.name })
      result.newMedicines.push({ id: created.id, name: created.name })
    }
    // Enrich existing medicines (fills empties; schedule/Rx only for
    // legacy name-only rows, never a downgrade). Same verified gate as
    // creation: schedule metadata is global catalogue state, so an
    // unverified pharmacy must not be able to mark a legacy medicine OTC.
    for (const m of existingMedicines) {
      const update = medicineEnrichmentUpdate(m, metadataByName.get(m.name.toLowerCase()) || {})
      if (Object.keys(update).length === 0) continue
      await db.medicine.update({ where: { id: m.id }, data: update })
      result.enrichedMedicines += 1
    }
  } else if (toCreate.length > 0) {
    result.pendingMedicines = toCreate.map(
      (n) => valid.find((r) => r.medicineName.toLowerCase() === n)!.medicineName,
    )
  }

  if (mode === 'metadata') {
    // No inventory writes at all in metadata mode; unresolved (pending)
    // medicines are reported per row, imported stays 0.
    for (const row of valid) {
      if (!nameToMed.has(row.medicineName.toLowerCase())) {
        result.skipped += 1
        result.errors.push({
          row: row.rowNumber,
          message: 'Medicine not in catalogue yet — pending admin review (verified pharmacies can add new medicines)',
          data: { medicineName: row.medicineName },
        })
      }
    }
  }

  // Bulk upsert inventory (pharmacyId + medicineId is unique).
  for (const row of mode === 'metadata' ? [] : valid) {
    const med = nameToMed.get(row.medicineName.toLowerCase())
    if (!med) {
      result.skipped += 1
      result.errors.push({
        row: row.rowNumber,
        message: 'Medicine not in catalogue yet — pending admin review (verified pharmacies can add new medicines)',
        data: { medicineName: row.medicineName },
      })
      continue
    }
    const existingInv = await db.inventory.findUnique({
      where: { pharmacyId_medicineId: { pharmacyId: id, medicineId: med.id } },
    })
    const expiryDate = new Date(row.expiryDate + 'T00:00:00Z')
    const availabilityStatus = row.quantity === 0 ? 'OUT_OF_STOCK' : row.quantity <= 5 ? 'LIMITED' : 'AVAILABLE'
    if (existingInv) {
      await db.inventory.update({
        where: { id: existingInv.id },
        data: {
          quantity: row.quantity,
          mrp: toPaise(row.mrp),
          sellingPrice: toPaise(row.sellingPrice),
          batchNumber: row.batchNumber || null,
          expiryDate,
          availabilityStatus,
        },
      })
    } else {
      await db.inventory.create({
        data: {
          pharmacyId: id,
          medicineId: med.id,
          quantity: row.quantity,
          mrp: toPaise(row.mrp),
          sellingPrice: toPaise(row.sellingPrice),
          batchNumber: row.batchNumber || null,
          expiryDate,
          availabilityStatus,
        },
      })
    }
    result.imported += 1
  }

  if (mode === 'inventory') {
    await relay({ channel: channels.pharmacy(id), event: 'inventory:update', payload: { importBatch: true, count: result.imported } })
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'INVENTORY_CSV_IMPORT',
      resourceType: 'Inventory',
      resourceId: id,
      metadata: JSON.stringify({
        mode: result.mode,
        imported: result.imported,
        skipped: result.skipped,
        errors: result.errors.length,
        newMedicines: result.newMedicines.length,
        enrichedMedicines: result.enrichedMedicines,
        pendingMedicines: result.pendingMedicines,
      }),
    },
  })

  return ok(result)
}

// GET /api/v1/pharmacies/[id]/inventory/import/template
// Returns a CSV template (header + 2 example rows) that pharmacies can download.
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { getSession } = await import('@/lib/api')
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session
  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    return forbidden('Forbidden')
  }
  const sample: TemplateRow[] = [
    {
      medicineName: 'Crocin 500mg', batchNumber: 'CRO2501A', expiryDate: '2027-12-31',
      quantity: 50, mrp: 30, sellingPrice: 28, genericName: 'Paracetamol',
      composition: 'Paracetamol 500mg', manufacturer: 'GSK', strength: '500mg',
      form: 'tablet', packSize: '15 tablets', category: 'analgesic',
      prescriptionRequired: false, schedule: 'OTC',
    },
    {
      medicineName: 'Azithral 500', batchNumber: 'AZI2502B', expiryDate: '2027-03-31',
      quantity: 20, mrp: 120, sellingPrice: 115, genericName: 'Azithromycin',
      composition: 'Azithromycin 500mg', manufacturer: 'Alembic', strength: '500mg',
      form: 'tablet', packSize: '3 tablets', category: 'antibiotic',
      prescriptionRequired: true, schedule: 'H',
    },
  ]
  const csv = rowsToCsv(sample)
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="swasth-inventory-template.csv"',
    },
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
export const GET = withApiErrorEnvelope(GETHandler)
