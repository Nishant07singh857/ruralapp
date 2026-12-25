// Upload malware scanning (audit C-H10: no AV scan; PDFs stored
// byte-identical and served inline = active-content risk).
//
// Two layers:
//  1. Built-in PDF active-content check (always on, no vendor): PDFs
//     carrying JavaScript / auto-actions / launch / embedded files are
//     rejected before storage. Legit prescription/lab PDFs are static
//     documents; active content has no clinical use.
//  2. External scanner hook (env-gated): when MALWARE_SCAN_URL is set,
//     document bytes are POSTed to it (application/octet-stream,
//     Bearer MALWARE_SCAN_API_KEY when set) and it must answer JSON
//     { "clean": true|false } or { "status": "clean"|"infected" }.
//     Infected / error / timeout => upload rejected, nothing stored
//     (quarantine-by-non-storage: suspect bytes never enter a bucket).
//     MALWARE_SCAN_REQUIRE=1 makes an UNCONFIGURED scanner fail closed
//     for document uploads (mirrors RATE_LIMIT_REQUIRE_REDIS) — set it
//     in production once a scanner (ClamAV sidecar / vendor API with a
//     signed DPA, since bytes may contain PHI) is provisioned.
//     Unset + not required = honestly NOT_SCANNED, layer 1 still on.
//
// Scanner contract is deliberately generic: any HTTP service that
// accepts raw bytes and returns the JSON above can sit behind it.

export type ScanStatus = 'CLEAN' | 'NOT_SCANNED' | 'INFECTED' | 'ACTIVE_CONTENT' | 'SCAN_FAILED'

export interface ScanResult {
  status: ScanStatus
  /** Human-safe reason when not CLEAN/NOT_SCANNED. */
  reason?: string
}

export interface UploadScanner {
  scan(input: { body: Buffer; kind: string; contentType: string }): Promise<ScanResult>
}

// PDF name objects that execute or embed content. Matched as whole
// name tokens; hex-escaped spellings (e.g. /Java#53cript) are decoded
// before matching so the obvious evasion does not work.
const PDF_ACTIVE_NAMES = [
  '/JavaScript',
  '/JS',
  '/OpenAction',
  '/AA',
  '/Launch',
  '/EmbeddedFile',
  '/EmbeddedFiles',
  '/RichMedia',
  '/XFA',
  '/SubmitForm',
  '/ImportData',
  '/GoToR',
  '/GoToE',
]

function decodePdfNameEscapes(text: string): string {
  return text.replace(/#([0-9A-Fa-f]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  )
}

/** Names of active-content features found in a PDF (empty = static). */
export function pdfActiveContentFeatures(buffer: Buffer): string[] {
  // latin1 keeps byte->char 1:1 so name tokens survive intact.
  const text = decodePdfNameEscapes(buffer.toString('latin1'))
  const found: string[] = []
  for (const name of PDF_ACTIVE_NAMES) {
    // Name token boundary: next char must not extend the name.
    const re = new RegExp(`${name.replace('/', '\\/')}(?![A-Za-z0-9])`)
    if (re.test(text)) found.push(name)
  }
  return found
}

export function malwareScanConfigured(): boolean {
  return Boolean(process.env.MALWARE_SCAN_URL?.trim())
}

export function malwareScanRequired(): boolean {
  return process.env.MALWARE_SCAN_REQUIRE === '1'
}

/** HTTP scanner from env; null when MALWARE_SCAN_URL is unset. */
export function envUploadScanner(
  fetchImpl: typeof fetch = fetch,
): UploadScanner | null {
  const url = process.env.MALWARE_SCAN_URL?.trim()
  if (!url) return null
  const apiKey = process.env.MALWARE_SCAN_API_KEY?.trim()
  const timeoutMs = Math.max(
    1000,
    Math.min(60_000, Number(process.env.MALWARE_SCAN_TIMEOUT_MS) || 15_000),
  )
  return {
    async scan({ body, kind, contentType }) {
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Upload-Kind': kind,
            'X-Upload-Content-Type': contentType,
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: new Uint8Array(body),
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!res.ok) {
          return { status: 'SCAN_FAILED', reason: `scanner returned ${res.status}` }
        }
        const data: any = await res.json().catch(() => null)
        if (data?.clean === true || data?.status === 'clean') return { status: 'CLEAN' }
        if (data?.clean === false || data?.status === 'infected') {
          return { status: 'INFECTED', reason: 'scanner reported infected content' }
        }
        return { status: 'SCAN_FAILED', reason: 'scanner response not understood' }
      } catch {
        return { status: 'SCAN_FAILED', reason: 'scanner unreachable' }
      }
    },
  }
}

/**
 * Scan one validated document upload. `scanner` is injectable for
 * tests; by default the env scanner is used. Fail-closed rules:
 * INFECTED / ACTIVE_CONTENT / SCAN_FAILED always reject; unconfigured
 * rejects only when MALWARE_SCAN_REQUIRE=1.
 */
export async function scanUpload(input: {
  body: Buffer
  kind: string
  contentType: string
  scanner?: UploadScanner | null
}): Promise<ScanResult> {
  if (input.kind === 'pdf') {
    const features = pdfActiveContentFeatures(input.body)
    if (features.length > 0) {
      return {
        status: 'ACTIVE_CONTENT',
        reason: `PDF contains active content (${features.join(', ')})`,
      }
    }
  }
  const scanner = input.scanner !== undefined ? input.scanner : envUploadScanner()
  if (!scanner) {
    if (malwareScanRequired()) {
      return {
        status: 'SCAN_FAILED',
        reason: 'MALWARE_SCAN_REQUIRE=1 but MALWARE_SCAN_URL is not configured',
      }
    }
    return { status: 'NOT_SCANNED' }
  }
  return scanner.scan(input)
}
