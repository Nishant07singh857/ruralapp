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
