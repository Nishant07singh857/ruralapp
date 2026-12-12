import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, forbidden } from '@/lib/api'
import { relay, channels } from '@/lib/realtime'
import { ROLES } from '@/lib/constants'
import { toPaise } from '@/lib/money'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, validateInput } from '@/lib/validation'

const postBodySchema = z.object({
  csvData: z.string().max(2000000).nullable().optional(),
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
}

interface ImportResult {
  imported: number
  skipped: number
  errors: Array<{ row: number; message: string; data?: Partial<CsvRow> }>
  newMedicines: Array<{ id: string; name: string }>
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
const REQUIRED_COLS_LOWER = REQUIRED_COLS.map((c) => c.toLowerCase())

function rowsToCsv(rows: CsvRow[]): string {
  const escape = (s: string) => `"${s.replace(/"/g, '""')}"`
  const header = REQUIRED_COLS.join(',')
  const body = rows
    .map((r) => [escape(r.medicineName), escape(r.batchNumber), escape(r.expiryDate), String(r.quantity), String(r.mrp), String(r.sellingPrice)].join(','))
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
  if (!expiryDate) errors.push('expiryDate is required')
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) errors.push('expiryDate must be YYYY-MM-DD')
  else {
    const d = new Date(expiryDate + 'T00:00:00Z')
    if (Number.isNaN(d.getTime())) errors.push('expiryDate is not a valid date')
    else if (d.getTime() <= Date.now()) errors.push('expiryDate must be in the future')
  }

  const quantity = parseInt(qtyRaw, 10)
  if (Number.isNaN(quantity) || quantity < 0) errors.push('quantity must be a non-negative integer')

  const mrp = parseFloat(mrpRaw)
  if (Number.isNaN(mrp) || mrp <= 0) errors.push('mrp must be > 0')

  const sellingPrice = parseFloat(sellRaw)
  if (Number.isNaN(sellingPrice) || sellingPrice <= 0) errors.push('sellingPrice must be > 0')

  if (!Number.isNaN(sellingPrice) && !Number.isNaN(mrp) && sellingPrice > mrp) {
    errors.push('sellingPrice cannot exceed MRP')
  }

  return {
    medicineName,
    batchNumber,
    expiryDate,
    quantity: Number.isNaN(quantity) ? 0 : quantity,
    mrp: Number.isNaN(mrp) ? 0 : mrp,
    sellingPrice: Number.isNaN(sellingPrice) ? 0 : sellingPrice,
    rowNumber,
    errors,
  }
}

// POST /api/v1/pharmacies/[id]/inventory/import
// CSV mrp/sellingPrice columns are RUPEES (human spreadsheet values) and
// are converted to paise on write — DB money is always paise.
// Accepts either multipart/form-data with `file` (a .csv) OR JSON body { csvData: string }.
// Returns { imported, skipped, errors, newMedicines }.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { getSession } = await import('@/lib/api')
  const session = await getSession(req)
  if (!session) return badRequest('Authentication required')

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
    const file = form.get('file')
    if (!file) return badRequest('file field required (CSV)')
    const bytes = await (file as File).arrayBuffer()
    csvText = new TextDecoder('utf-8').decode(bytes)
  } else {
    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    csvText = (body.csvData || '').toString()
  }
  if (!csvText.trim()) return badRequest('Empty CSV')

  const rows = parseCsv(csvText)
  if (rows.length < 2) return badRequest('CSV must contain a header row and at least one data row')

  const headerCells = rows[0].map((h) => h.trim())
  const headerIdx: Record<string, number> = {}
  for (let i = 0; i < headerCells.length; i++) {
    const key = headerCells[i].toLowerCase()
    const idx = REQUIRED_COLS_LOWER.indexOf(key)
    if (idx >= 0) headerIdx[REQUIRED_COLS[idx]] = i
  }
  for (const c of REQUIRED_COLS) {
    if (headerIdx[c] === undefined) return badRequest(`Missing required CSV column: ${c}`)
  }

  const result: ImportResult = { imported: 0, skipped: 0, errors: [], newMedicines: [] }
  const valid: ParsedRow[] = []

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]
    const raw: Record<string, string> = {}
    for (const c of REQUIRED_COLS) {
      const idx = headerIdx[c]
      raw[c] = (cells[idx] || '').toString().trim()
    }
    const parsed = validateRow(raw, i + 1)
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
  const allMedicines = await db.medicine.findMany({ select: { id: true, name: true } })
  const nameToMed = new Map<string, { id: string; name: string }>()
  for (const m of allMedicines) nameToMed.set(m.name.toLowerCase(), { id: m.id, name: m.name })

  const toCreate = namesLower.filter((n) => !nameToMed.has(n))
  for (const n of toCreate) {
    const created = await db.medicine.create({
      data: {
        name: valid.find((r) => r.medicineName.toLowerCase() === n)!.medicineName,
      },
    })
    nameToMed.set(n, { id: created.id, name: created.name })
    result.newMedicines.push({ id: created.id, name: created.name })
  }

  // Bulk upsert inventory (pharmacyId + medicineId is unique).
  for (const row of valid) {
    const med = nameToMed.get(row.medicineName.toLowerCase())!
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

  await relay({ channel: channels.pharmacy(id), event: 'inventory:update', payload: { importBatch: true, count: result.imported } })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'INVENTORY_CSV_IMPORT',
      resourceType: 'Inventory',
      resourceId: id,
      metadata: JSON.stringify({
        imported: result.imported,
        skipped: result.skipped,
        errors: result.errors.length,
        newMedicines: result.newMedicines.length,
      }),
    },
  })

  return ok(result)
}

// GET /api/v1/pharmacies/[id]/inventory/import/template
// Returns a CSV template (header + 2 example rows) that pharmacies can download.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const { getSession } = await import('@/lib/api')
  const session = await getSession(req)
  if (!session) return badRequest('Authentication required')
  const pharmacy = await db.pharmacy.findUnique({ where: { id } })
  if (!pharmacy) return notFound('Pharmacy not found')
  if (session.role !== ROLES.ADMIN && pharmacy.userId !== session.userId) {
    return forbidden('Forbidden')
  }
  const sample: CsvRow[] = [
    { medicineName: 'Crocin 500mg', batchNumber: 'CRO2501A', expiryDate: '2026-12-31', quantity: 50, mrp: 30, sellingPrice: 28 },
    { medicineName: 'Azithral 500', batchNumber: 'AZI2502B', expiryDate: '2027-03-31', quantity: 20, mrp: 120, sellingPrice: 115 },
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
