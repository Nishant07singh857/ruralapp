// Fail-closed upload validation (HIGH item 23; Round-1 audit item 19:
// every upload route goes through this one validator).
//
// Client-supplied file name / extension / Content-Type are NEVER trusted on
// their own: the actual bytes are sniffed (magic numbers), any declared
// type or extension that disagrees with the sniffed type rejects the
// upload, images must actually decode through sharp (rejects truncated /
// polyglot files), and re-encoding strips EXIF/GPS/XMP metadata (PHI in
// prescription / proof photos) while applying EXIF orientation first so
// the image is not stored sideways. PDFs, audio and CSV pass through
// byte-identical after magic/content sniffing (no EXIF to strip; audio is
// transcribed transiently, never stored; CSV is parsed, never stored).
// Document kinds additionally pass the malware/active-content scan in
// src/lib/upload-scan.ts (audit C-H10) before anything is stored.
import sharp from 'sharp'
import { scanUpload, type ScanStatus, type UploadScanner } from './upload-scan'

export type UploadKind =
  | 'pdf' | 'png' | 'jpg' | 'webp' // documents / images
  | 'webm' | 'ogg' | 'mp3' | 'wav' | 'm4a' // audio (voice order)
  | 'csv' // inventory import

export const UPLOAD_CONTENT_TYPES: Record<UploadKind, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  csv: 'text/csv',
}

/** Default when a route does not pass `allowed`: documents only. Audio/CSV
 *  kinds exist in the sniffer but must be opted into explicitly, so a
 *  document route can never silently start accepting them. */
export const DOCUMENT_UPLOAD_KINDS: readonly UploadKind[] = ['pdf', 'png', 'jpg', 'webp']
export const IMAGE_UPLOAD_KINDS: readonly UploadKind[] = ['png', 'jpg', 'webp']
export const AUDIO_UPLOAD_KINDS: readonly UploadKind[] = ['webm', 'ogg', 'mp3', 'wav', 'm4a']

/** Declared Content-Types browsers legitimately send for each kind. The
 *  canonical type is always allowed; anything outside the set rejects. */
const DECLARED_TYPE_ALIASES: Partial<Record<UploadKind, readonly string[]>> = {
  wav: ['audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
  m4a: ['audio/x-m4a', 'audio/m4a'],
  mp3: ['audio/mp3'],
  ogg: ['audio/opus', 'application/ogg'],
  // Excel labels .csv as vnd.ms-excel; some OSes send text/plain.
  csv: ['application/csv', 'text/plain', 'application/vnd.ms-excel'],
}

/** Decompression-bomb guard: reject absurd pixel counts before re-encode. */
export const MAX_IMAGE_PIXELS = 40_000_000
export const MAX_IMAGE_DIMENSION = 12_000

function looksLikeCsvText(buffer: Buffer): boolean {
  // CSV has no magic number; the content check is: strict UTF-8, no NUL /
  // control bytes (binary payloads renamed .csv die here), and at least
  // one comma or newline (a lone word is not a spreadsheet). Row/column/
  // cell bounds stay in src/lib/inventory-import.ts.
  if (buffer.includes(0)) return false
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return false
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) return false
  return text.includes(',') || text.includes('\n')
}

export function sniffUploadKind(buffer: Buffer): UploadKind | null {
  if (buffer.length < 12) {
    // Still allow the short signatures below to be checked precisely.
    if (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf'
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
    if (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === 'OggS') return 'ogg'
    if (buffer.length >= 3 && buffer.subarray(0, 3).toString('latin1') === 'ID3') return 'mp3'
    return null
  }
  const head4 = buffer.subarray(0, 4).toString('latin1')
  if (head4 === '%PDF') return 'pdf'
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
  if (head4 === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  if (head4 === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WAVE') return 'wav'
  // EBML header (WebM/Matroska). Declared-type agreement below is what
  // keeps a .mkv video out of the audio route.
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm'
  if (head4 === 'OggS') return 'ogg'
  if (buffer.subarray(0, 3).toString('latin1') === 'ID3') return 'mp3'
  // MPEG audio frame sync: 11 sync bits, layer bits non-zero, not AAC ADTS
  // (0xfff1/0xfff9 are AAC, deliberately not accepted as mp3).
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0 && (buffer[1] & 0x06) !== 0 && buffer[1] !== 0xf1 && buffer[1] !== 0xf9) {
    return 'mp3'
  }
  // ISO-BMFF: size(4) + 'ftyp' + brand. Only audio brands count as m4a;
  // a video mp4 (isom/mp42/avc1...) is not a voice recording.
  if (buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('latin1')
    if (brand.startsWith('M4A') || brand.startsWith('M4B') || brand === 'mp4a') return 'm4a'
    return null
  }
  if (looksLikeCsvText(buffer)) return 'csv'
  return null
}

export interface ValidatedUpload {
  kind: UploadKind
  /** Server-derived extension (jpg, never jpeg) for the stored object key. */
  ext: UploadKind
  contentType: string
  /** Bytes to store: EXIF-stripped re-encode for images, original otherwise. */
  body: Buffer
  sizeBytes: number
  /** Malware/active-content scan outcome (documents); NOT_SCANNED when
   *  no scanner is configured and none is required — never fake CLEAN. */
  scanStatus: ScanStatus
}

export type UploadValidationResult =
  | { ok: true; upload: ValidatedUpload }
  | { ok: false; error: string }

function extensionKind(fileName: string | null | undefined): UploadKind | 'other' | null {
  if (!fileName) return null
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  if (!ext || ext === fileName.toLowerCase()) return null
  if (ext === 'jpeg') return 'jpg'
  if (ext === 'wave') return 'wav'
  if (ext === 'mp4') return 'm4a'
  const kinds: UploadKind[] = ['pdf', 'png', 'jpg', 'webp', 'webm', 'ogg', 'mp3', 'wav', 'm4a', 'csv']
  if ((kinds as string[]).includes(ext)) return ext as UploadKind
  return 'other'
}

/**
 * Validate + sanitise one uploaded file.
 * - size must be 1..maxBytes
 * - magic bytes must sniff as a known kind, and be in `allowed`
 *   (default: DOCUMENT_UPLOAD_KINDS — pdf/png/jpg/webp only)
 * - a declared Content-Type (other than empty / octet-stream) and a file
 *   extension, when present, must AGREE with the sniffed type
 * - images are decoded + re-encoded without metadata (EXIF strip);
 *   undecodable images are rejected, never stored raw
 */
async function scanDocument(
  input: { scanner?: UploadScanner | null },
  kind: UploadKind,
  body: Buffer,
): Promise<{ ok: true; scanStatus: ScanStatus } | { ok: false; error: string }> {
  const result = await scanUpload({
    body,
    kind,
    contentType: UPLOAD_CONTENT_TYPES[kind],
    scanner: input.scanner,
  })
  if (result.status === 'CLEAN' || result.status === 'NOT_SCANNED') {
    return { ok: true, scanStatus: result.status }
  }
  if (result.status === 'INFECTED' || result.status === 'ACTIVE_CONTENT') {
    return {
      ok: false,
      error: 'This file was rejected by the safety scan. Please upload a clean PDF or photo.',
    }
  }
  return {
    ok: false,
    error: 'File safety scan is unavailable right now. Please try again later.',
  }
}

export async function validateAndSanitiseUpload(input: {
  buffer: Buffer
  fileName?: string | null
  declaredContentType?: string | null
  maxBytes: number
  allowed?: readonly UploadKind[]
  /** Test seam; defaults to the env-configured scanner. */
  scanner?: UploadScanner | null
}): Promise<UploadValidationResult> {
  const { buffer, maxBytes } = input
  if (!buffer || buffer.length === 0) return { ok: false, error: 'File is empty' }
  if (buffer.length > maxBytes) {
    const limit = maxBytes >= 1024 * 1024
      ? `${Math.floor(maxBytes / (1024 * 1024))}MB`
      : `${Math.floor(maxBytes / 1024)}KB`
    return { ok: false, error: `File too large (max ${limit})` }
  }
  const kind = sniffUploadKind(buffer)
  if (!kind) {
    return { ok: false, error: 'Unsupported file content. Only PDF, PNG, JPG or WebP are allowed.' }
  }
  const allowed = input.allowed ?? DOCUMENT_UPLOAD_KINDS
  if (!allowed.includes(kind)) {
    return { ok: false, error: 'Unsupported file content for this upload.' }
  }
  const declared = (input.declaredContentType || '').split(';')[0].trim().toLowerCase()
  const declaredOk =
    !declared ||
    declared === 'application/octet-stream' ||
    declared === UPLOAD_CONTENT_TYPES[kind] ||
    (DECLARED_TYPE_ALIASES[kind] ?? []).includes(declared)
  if (!declaredOk) {
    return { ok: false, error: 'File content does not match its declared type.' }
  }
  const extKind = extensionKind(input.fileName)
  if (extKind && extKind !== kind) {
    return { ok: false, error: 'File content does not match its file extension.' }
  }

  if (kind !== 'png' && kind !== 'jpg' && kind !== 'webp') {
    // PDF / audio / CSV: sniffed + agreement-checked above, stored/used
    // byte-identical (no EXIF surface; see header note). PDFs are stored
    // and later served, so they pass the scan; audio/CSV are transient
    // (transcribed/parsed, never stored) and are not scanned.
    let scanStatus: ScanStatus = 'NOT_SCANNED'
    if (kind === 'pdf') {
      const scan = await scanDocument(input, kind, buffer)
      if (!scan.ok) return scan
      scanStatus = scan.scanStatus
    }
    return {
      ok: true,
      upload: { kind, ext: kind, contentType: UPLOAD_CONTENT_TYPES[kind], body: buffer, sizeBytes: buffer.length, scanStatus },
    }
  }

  let body: Buffer
  try {
    const image = sharp(buffer, { failOn: 'error', limitInputPixels: MAX_IMAGE_PIXELS })
    const meta = await image.metadata()
    if (!meta.width || !meta.height) return { ok: false, error: 'Image could not be read.' }
    if (meta.width > MAX_IMAGE_DIMENSION || meta.height > MAX_IMAGE_DIMENSION) {
      return { ok: false, error: 'Image dimensions are too large.' }
    }
    // rotate() bakes EXIF orientation into pixels; sharp drops EXIF/GPS/XMP
    // unless withMetadata() is called — it deliberately is not.
    const pipeline = image.rotate()
    body =
      kind === 'jpg'
        ? await pipeline.jpeg({ quality: 92 }).toBuffer()
        : kind === 'png'
          ? await pipeline.png().toBuffer()
          : await pipeline.webp({ quality: 92 }).toBuffer()
  } catch {
    return { ok: false, error: 'Image could not be read. Please upload a valid PNG, JPG or WebP.' }
  }
  if (body.length === 0 || body.length > maxBytes) {
    return { ok: false, error: 'Image could not be processed safely.' }
  }
  // Scan the exact bytes that will be stored (post re-encode).
  const scan = await scanDocument(input, kind, body)
  if (!scan.ok) return scan
  return {
    ok: true,
    upload: { kind, ext: kind, contentType: UPLOAD_CONTENT_TYPES[kind], body, sizeBytes: body.length, scanStatus: scan.scanStatus },
  }
}
