// Inventory CSV import bounds (HIGH item 23): size / row / type limits and
// the verified-pharmacy rule for creating GLOBAL catalogue medicines.
// Pure helpers so the route stays thin and the limits are unit-testable.

export const MAX_CSV_BYTES = 1_000_000 // ~1MB; 2,000 rows fit comfortably
export const MAX_CSV_ROWS = 2_000 // data rows, excluding header
export const MAX_CSV_COLUMNS = 20
export const MAX_CSV_CELL_CHARS = 200
export const MAX_MEDICINE_NAME_CHARS = 120
export const MAX_BATCH_CHARS = 64
export const MAX_QUANTITY = 100_000
export const MAX_PRICE_RUPEES = 1_000_000

const CSV_CONTENT_TYPES = new Set([
  'text/csv',
  'application/csv',
  'text/plain',
  'application/vnd.ms-excel', // Excel labels .csv this way
  'application/octet-stream',
  '',
])

/** Multipart file must look like a CSV by name AND declared type. */
export function isCsvUpload(fileName: string | null | undefined, contentType: string | null | undefined): boolean {
  const name = (fileName || '').toLowerCase()
  const type = (contentType || '').split(';')[0].trim().toLowerCase()
  if (!CSV_CONTENT_TYPES.has(type)) return false
  // A name, when present, must end .csv (reject .xlsx/.exe renamed uploads).
  if (name && !name.endsWith('.csv')) return false
  return true
}

export type CsvTextResult = { ok: true; text: string } | { ok: false; error: string }

/** Byte-size bound + strict UTF-8 (fatal) + NUL/binary rejection + BOM strip. */
export function decodeCsvBytes(bytes: Uint8Array): CsvTextResult {
  if (bytes.length === 0) return { ok: false, error: 'Empty CSV' }
  if (bytes.length > MAX_CSV_BYTES) {
    return { ok: false, error: `CSV too large (max ${MAX_CSV_BYTES} bytes)` }
  }
  if (bytes.includes(0)) return { ok: false, error: 'CSV must be plain text (binary content rejected)' }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { ok: false, error: 'CSV must be UTF-8 text' }
  }
  return { ok: true, text: text.replace(/^\uFEFF/, '') }
}

export function validateCsvText(text: string): CsvTextResult {
  return decodeCsvBytes(new TextEncoder().encode(text))
}

/** Row/column/cell shape bounds over already-parsed rows (header included). */
export function checkCsvShape(rows: string[][]): string | null {
  if (rows.length - 1 > MAX_CSV_ROWS) return `CSV has too many rows (max ${MAX_CSV_ROWS})`
  for (const row of rows) {
    if (row.length > MAX_CSV_COLUMNS) return `CSV has too many columns (max ${MAX_CSV_COLUMNS})`
    for (const cell of row) {
      if (cell.length > MAX_CSV_CELL_CHARS) return `CSV cell too long (max ${MAX_CSV_CELL_CHARS} characters)`
    }
  }
  return null
}

/** Strict integer (parseInt would accept "10abc"); bounded. */
export function parseBoundedQuantity(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null
  const n = Number(raw.trim())
  return Number.isSafeInteger(n) && n <= MAX_QUANTITY ? n : null
}

/** Strict decimal rupees, at most 2dp, bounded (rejects "1e9", "12abc"). */
export function parseBoundedPrice(raw: string): number | null {
  const s = raw.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 && n <= MAX_PRICE_RUPEES ? n : null
}

/**
 * Only a VERIFIED (APPROVED) pharmacy — or an admin acting for one — may
 * create new global catalogue medicines via import. Everyone else's
 * unknown-medicine rows become a pending catalogue request, never a
 * silently-created (possibly schedule-poisoning) Medicine row.
 */
export function canCreateCatalogueMedicine(input: {
  role: string
  pharmacyVerificationStatus?: string | null
}): boolean {
  if (input.role === 'ADMIN' || input.role === 'SUPER_ADMIN') return true
  return input.pharmacyVerificationStatus === 'APPROVED'
}

// ---------------------------------------------------------------------------
// Optional medicine metadata columns.
//
// A name-only import used to create global Medicine rows with the schema
// defaults (prescriptionRequired=false, schedule=null): the order gate
// fails closed on a null schedule, but cart/UI Rx badges were wrong and
// genuine OTC medicines got unnecessary gate friction. Importers may now
// supply metadata columns; when they don't, new medicines are created
// fail-closed (prescriptionRequired=true, schedule=null) so the UI shows
// Rx until the row is enriched. Existing rows are only ever enriched
// (empty fields filled); a known schedule / Rx flag is never downgraded.

export const OPTIONAL_METADATA_COLS = [
  'genericName', 'composition', 'manufacturer', 'strength', 'form',
  'packSize', 'category', 'prescriptionRequired', 'schedule',
] as const

export type MedicineSchedule = 'H' | 'H1' | 'X' | 'OTC'

export interface MedicineMetadata {
  genericName?: string
  composition?: string
  manufacturer?: string
  strength?: string
  form?: string
  packSize?: string
  category?: string
  prescriptionRequired?: boolean
  schedule?: MedicineSchedule
}

const TEXT_METADATA_COLS = [
  'genericName', 'composition', 'manufacturer', 'strength', 'form',
  'packSize', 'category',
] as const

/** "Schedule H" / "schedule-h1" / "h" -> 'H' | 'H1' | 'X' | 'OTC', else null. */
export function normaliseSchedule(raw: string): MedicineSchedule | null {
  const s = raw.trim().toUpperCase().replace(/^SCHEDULE[\s_-]*/, '').replace(/[\s_-]+/g, '')
  return s === 'H' || s === 'H1' || s === 'X' || s === 'OTC' ? s : null
}

export interface ParsedMedicineMetadata {
  metadata: MedicineMetadata
  errors: string[]
}

/**
 * Validate the optional metadata columns of one CSV row. Only provided
 * (non-empty) fields land in `metadata`. Consistency is fail-closed:
 * a prescription schedule (H/H1/X) with prescriptionRequired=false, or
 * OTC with prescriptionRequired=true, is a row error.
 */
export function parseMedicineMetadata(raw: Record<string, string>): ParsedMedicineMetadata {
  const metadata: MedicineMetadata = {}
  const errors: string[] = []

  for (const col of TEXT_METADATA_COLS) {
    const value = (raw[col] || '').toString().trim()
    if (!value) continue
    if (value.length > MAX_CSV_CELL_CHARS) {
      errors.push(`${col} too long (max ${MAX_CSV_CELL_CHARS})`)
      continue
    }
    metadata[col] = value
  }

  const rxRaw = (raw.prescriptionRequired || '').toString().trim().toLowerCase()
  if (rxRaw) {
    if (rxRaw === 'true' || rxRaw === 'yes' || rxRaw === '1') metadata.prescriptionRequired = true
    else if (rxRaw === 'false' || rxRaw === 'no' || rxRaw === '0') metadata.prescriptionRequired = false
    else errors.push('prescriptionRequired must be true or false')
  }

  const scheduleRaw = (raw.schedule || '').toString().trim()
  if (scheduleRaw) {
    const schedule = normaliseSchedule(scheduleRaw)
    if (!schedule) errors.push('schedule must be H, H1, X or OTC')
    else metadata.schedule = schedule
  }

  if (metadata.schedule && metadata.schedule !== 'OTC' && metadata.prescriptionRequired === false) {
    errors.push(`schedule ${metadata.schedule} requires prescriptionRequired=true`)
  }
  if (metadata.schedule === 'OTC' && metadata.prescriptionRequired === true) {
    errors.push('schedule OTC requires prescriptionRequired=false')
  }

  return { metadata, errors }
}

export interface NewMedicineData extends Omit<MedicineMetadata, 'schedule' | 'prescriptionRequired'> {
  name: string
  prescriptionRequired: boolean
  schedule: MedicineSchedule | null
}

/**
 * Creation data for a brand-new catalogue medicine. No metadata =>
 * fail-closed (Rx badge shown, gate treats null schedule as H).
 * H/H1/X forces prescriptionRequired=true; OTC forces false (the gate
 * only treats OTC as ungated when the flag is explicitly false).
 */
export function newMedicineData(name: string, metadata: MedicineMetadata): NewMedicineData {
  const schedule = metadata.schedule ?? null
  const prescriptionRequired =
    schedule === 'OTC' ? false
    : schedule !== null ? true
    : metadata.prescriptionRequired ?? true
  return { ...metadata, name, prescriptionRequired, schedule }
}

export interface ExistingMedicineFields {
  genericName?: string | null
  composition?: string | null
  manufacturer?: string | null
  strength?: string | null
  form?: string | null
  packSize?: string | null
  category?: string | null
  prescriptionRequired?: boolean | null
  schedule?: string | null
}

/**
 * Enrichment update for an EXISTING medicine matched by name. Text fields
 * are filled only when empty. schedule/prescriptionRequired are set from
 * metadata only for legacy name-only rows (schedule null/empty); an
 * existing schedule is never changed and prescriptionRequired is never
 * downgraded true->false once a schedule exists. Returns {} when there
 * is nothing safe to fill.
 */
export function medicineEnrichmentUpdate(
  existing: ExistingMedicineFields,
  metadata: MedicineMetadata,
): Partial<MedicineMetadata> {
  const update: Partial<MedicineMetadata> = {}

  for (const col of TEXT_METADATA_COLS) {
    const value = metadata[col]
    if (value && !(existing[col] || '').toString().trim()) update[col] = value
  }

  const legacy = !(existing.schedule || '').toString().trim()
  if (legacy) {
    if (metadata.schedule) {
      update.schedule = metadata.schedule
      // Keep the pair consistent for the gate: OTC needs an explicit
      // false, H/H1/X an explicit true.
      update.prescriptionRequired = metadata.schedule !== 'OTC'
    } else if (metadata.prescriptionRequired !== undefined) {
      update.prescriptionRequired = metadata.prescriptionRequired
    }
  }

  // No-op writes don't count as enrichment.
  if (update.prescriptionRequired !== undefined
    && update.prescriptionRequired === existing.prescriptionRequired
    && update.schedule === undefined) {
    delete update.prescriptionRequired
  }

  return update
}

export const INVENTORY_COLS = ['batchNumber', 'expiryDate', 'quantity', 'mrp', 'sellingPrice'] as const

export type ImportMode =
  | { mode: 'inventory' }
  | { mode: 'metadata' }
  | { mode: 'invalid'; error: string }

/**
 * Header-mode decision. Full inventory header (medicineName + all five
 * inventory columns, metadata columns optional) imports stock as before.
 * medicineName + at least one metadata column and NO inventory columns is
 * catalogue-metadata-only: create/enrich medicines, zero inventory writes
 * (so enriching the live name-only catalogue cannot overwrite batch /
 * expiry / price). A mixed header (some but not all inventory columns)
 * stays an error, as before.
 */
export function detectImportMode(headerCells: string[]): ImportMode {
  const headers = new Set(headerCells.map((h) => h.trim().toLowerCase()))
  if (!headers.has('medicinename')) {
    return { mode: 'invalid', error: 'Missing required CSV column: medicineName' }
  }
  const present = INVENTORY_COLS.filter((c) => headers.has(c.toLowerCase()))
  if (present.length === INVENTORY_COLS.length) return { mode: 'inventory' }
  if (present.length === 0) {
    const hasMetadata = OPTIONAL_METADATA_COLS.some((c) => headers.has(c.toLowerCase()))
    if (hasMetadata) return { mode: 'metadata' }
  }
  const missing = INVENTORY_COLS.find((c) => !headers.has(c.toLowerCase()))
  return { mode: 'invalid', error: `Missing required CSV column: ${missing}` }
}
