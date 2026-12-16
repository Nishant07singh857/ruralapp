// Fail-closed upload validation (HIGH item 23).
//
// Client-supplied file name / extension / Content-Type are NEVER trusted on
// their own: the actual bytes are sniffed (magic numbers), any declared
// type or extension that disagrees with the sniffed type rejects the
// upload, images must actually decode through sharp (rejects truncated /
// polyglot files), and re-encoding strips EXIF/GPS/XMP metadata (PHI in
// prescription photos) while applying EXIF orientation first so the image
// is not stored sideways. PDFs pass through byte-identical (no EXIF).
import sharp from 'sharp'

export type UploadKind = 'pdf' | 'png' | 'jpg' | 'webp'

export const UPLOAD_CONTENT_TYPES: Record<UploadKind, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
}

/** Decompression-bomb guard: reject absurd pixel counts before re-encode. */
export const MAX_IMAGE_PIXELS = 40_000_000
export const MAX_IMAGE_DIMENSION = 12_000

export function sniffUploadKind(buffer: Buffer): UploadKind | null {
  if (buffer.length < 12) {
    // Still allow the short signatures below to be checked precisely.
    if (buffer.length >= 4 && buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf'
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
    return null
  }
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf'
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'png'
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg'
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) return 'webp'
  return null
}

export interface ValidatedUpload {
  kind: UploadKind
  /** Server-derived extension (jpg, never jpeg) for the stored object key. */
  ext: UploadKind
  contentType: string
  /** Bytes to store: EXIF-stripped re-encode for images, original for PDF. */
  body: Buffer
  sizeBytes: number
}

export type UploadValidationResult =
  | { ok: true; upload: ValidatedUpload }
  | { ok: false; error: string }

function extensionKind(fileName: string | null | undefined): UploadKind | 'other' | null {
  if (!fileName) return null
  const ext = (fileName.split('.').pop() || '').toLowerCase()
  if (!ext || ext === fileName.toLowerCase()) return null
  if (ext === 'jpeg') return 'jpg'
  if (ext === 'pdf' || ext === 'png' || ext === 'jpg' || ext === 'webp') return ext
  return 'other'
}

/**
 * Validate + sanitise one uploaded document/image.
 * - size must be 1..maxBytes
 * - magic bytes must be PDF/PNG/JPG/WebP (and in `allowed` when given)
 * - a declared Content-Type (other than empty / octet-stream) and a file
 *   extension, when present, must AGREE with the sniffed type
 * - images are decoded + re-encoded without metadata (EXIF strip);
 *   undecodable images are rejected, never stored raw
 */
export async function validateAndSanitiseUpload(input: {
  buffer: Buffer
  fileName?: string | null
  declaredContentType?: string | null
  maxBytes: number
  allowed?: readonly UploadKind[]
}): Promise<UploadValidationResult> {
  const { buffer, maxBytes } = input
  if (!buffer || buffer.length === 0) return { ok: false, error: 'File is empty' }
  if (buffer.length > maxBytes) {
    return { ok: false, error: `File too large (max ${Math.floor(maxBytes / (1024 * 1024))}MB)` }
  }
  const kind = sniffUploadKind(buffer)
  if (!kind) {
    return { ok: false, error: 'Unsupported file content. Only PDF, PNG, JPG or WebP are allowed.' }
  }
  if (input.allowed && !input.allowed.includes(kind)) {
    return { ok: false, error: 'Unsupported file content for this upload.' }
  }
  const declared = (input.declaredContentType || '').split(';')[0].trim().toLowerCase()
  if (declared && declared !== 'application/octet-stream' && declared !== UPLOAD_CONTENT_TYPES[kind]) {
    return { ok: false, error: 'File content does not match its declared type.' }
  }
  const extKind = extensionKind(input.fileName)
  if (extKind && extKind !== kind) {
    return { ok: false, error: 'File content does not match its file extension.' }
  }

  if (kind === 'pdf') {
    return {
      ok: true,
      upload: { kind, ext: kind, contentType: UPLOAD_CONTENT_TYPES[kind], body: buffer, sizeBytes: buffer.length },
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
  return {
    ok: true,
    upload: { kind, ext: kind, contentType: UPLOAD_CONTENT_TYPES[kind], body, sizeBytes: body.length },
  }
}
