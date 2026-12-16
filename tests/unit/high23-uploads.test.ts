import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'
import sharp from 'sharp'

vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/consent', () => ({ checkConsent: async () => ({ allowed: false }) }))

import { sniffUploadKind, validateAndSanitiseUpload } from '@/lib/upload-validation'
import {
  canCreateCatalogueMedicine, checkCsvShape, decodeCsvBytes, isCsvUpload,
  parseBoundedPrice, parseBoundedQuantity, MAX_CSV_BYTES, MAX_CSV_ROWS,
} from '@/lib/inventory-import'
import { decidePrescriptionAccess } from '@/lib/prescription-read-access'

const root = path.resolve(__dirname, '../..')
const src = (p: string) => readFileSync(path.join(root, p), 'utf8')

async function jpegWithExif(): Promise<Buffer> {
  const base = await sharp({
    create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 30, b: 30 } },
  }).jpeg().toBuffer()
  // Craft an APP1 EXIF segment carrying a GPS marker, inserted after SOI.
  const payload = Buffer.from('Exif\0\0GPS-MARKER-28.6139-77.2090-PHI', 'latin1')
  const seg = Buffer.alloc(4 + payload.length)
  seg[0] = 0xff; seg[1] = 0xe1
  seg.writeUInt16BE(payload.length + 2, 2)
  payload.copy(seg, 4)
  return Buffer.concat([base.subarray(0, 2), seg, base.subarray(2)])
}

describe('HIGH23 upload magic-byte validation', () => {
  it('sniffs by content, not name', () => {
    expect(sniffUploadKind(Buffer.from('%PDF-1.7 rest'))).toBe('pdf')
    expect(sniffUploadKind(Buffer.from('<html><script>'))).toBeNull()
    expect(sniffUploadKind(Buffer.from([0x4d, 0x5a, 0x90, 0x00]))).toBeNull() // MZ exe
  })

  it('rejects renamed HTML/exe claiming to be a PDF/image', async () => {
    const html = await validateAndSanitiseUpload({
      buffer: Buffer.from('<html>evil</html>'), fileName: 'doc.pdf',
      declaredContentType: 'application/pdf', maxBytes: 1024 * 1024,
    })
    expect(html.ok).toBe(false)
  })

  it('rejects declared-type / extension mismatch with real bytes', async () => {
    const jpg = await jpegWithExif()
    const wrongType = await validateAndSanitiseUpload({
      buffer: jpg, fileName: 'rx.jpg', declaredContentType: 'application/pdf',
      maxBytes: 1024 * 1024,
    })
    expect(wrongType.ok).toBe(false)
    const wrongExt = await validateAndSanitiseUpload({
      buffer: jpg, fileName: 'rx.pdf', declaredContentType: 'image/jpeg',
      maxBytes: 1024 * 1024,
    })
    expect(wrongExt.ok).toBe(false)
  })

  it('enforces size bounds and emptiness', async () => {
    expect((await validateAndSanitiseUpload({ buffer: Buffer.alloc(0), maxBytes: 10 })).ok).toBe(false)
    const big = await validateAndSanitiseUpload({
      buffer: Buffer.from('%PDF-' + 'x'.repeat(100)), maxBytes: 10,
    })
    expect(big.ok).toBe(false)
  })

  it('strips EXIF/GPS from prescription JPEGs (crafted buffer)', async () => {
    const jpg = await jpegWithExif()
    expect(jpg.includes('GPS-MARKER')).toBe(true)
    const res = await validateAndSanitiseUpload({
      buffer: jpg, fileName: 'rx.jpg', declaredContentType: 'image/jpeg',
      maxBytes: 1024 * 1024,
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.upload.body.includes('GPS-MARKER')).toBe(false)
      const meta = await sharp(res.upload.body).metadata()
      expect(meta.exif).toBeUndefined()
      expect(meta.format).toBe('jpeg')
    }
  })

  it('rejects undecodable image bytes with a valid magic header', async () => {
    const fakePng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from('not-a-real-png-body'),
    ])
    const res = await validateAndSanitiseUpload({
      buffer: fakePng, fileName: 'rx.png', declaredContentType: 'image/png',
      maxBytes: 1024 * 1024,
    })
    expect(res.ok).toBe(false)
  })

  it('insurance + prescription routes use the shared validator', () => {
    expect(src('src/app/api/v1/insurance/documents/route.ts')).toContain('validateAndSanitiseUpload')
    expect(src('src/app/api/v1/uploads/prescription/route.ts')).toContain('validateAndSanitiseUpload')
  })
})

describe('HIGH23 inventory CSV bounds + catalogue gate', () => {
  it('bounds bytes, binary content and UTF-8', () => {
    expect(decodeCsvBytes(new Uint8Array(MAX_CSV_BYTES + 1)).ok).toBe(false)
    expect(decodeCsvBytes(Buffer.from('a,b\0c')).ok).toBe(false)
    expect(decodeCsvBytes(Buffer.from([0xff, 0xfe, 0x41])).ok).toBe(false)
    expect(decodeCsvBytes(Buffer.from('\uFEFFa,b\n1,2')).ok).toBe(true)
  })

  it('bounds rows/columns/cells', () => {
    const rows = [['h'], ...Array.from({ length: MAX_CSV_ROWS + 1 }, () => ['x'])]
    expect(checkCsvShape(rows)).toContain('too many rows')
    expect(checkCsvShape([Array(21).fill('x')])).toContain('too many columns')
    expect(checkCsvShape([['x'.repeat(201)]])).toContain('too long')
    expect(checkCsvShape([['a', 'b'], ['1', '2']])).toBeNull()
  })

  it('strict numeric parsing (no parseInt/parseFloat laxity)', () => {
    expect(parseBoundedQuantity('10abc')).toBeNull()
    expect(parseBoundedQuantity('-1')).toBeNull()
    expect(parseBoundedQuantity('100001')).toBeNull()
    expect(parseBoundedQuantity('50')).toBe(50)
    expect(parseBoundedPrice('1e9')).toBeNull()
    expect(parseBoundedPrice('12.345')).toBeNull()
    expect(parseBoundedPrice('0')).toBeNull()
    expect(parseBoundedPrice('28.50')).toBe(28.5)
  })

  it('CSV type check by name and declared type', () => {
    expect(isCsvUpload('stock.csv', 'text/csv')).toBe(true)
    expect(isCsvUpload('stock.xlsx', 'text/csv')).toBe(false)
    expect(isCsvUpload('stock.csv', 'application/x-msdownload')).toBe(false)
  })

  it('only verified pharmacy / admin creates global catalogue medicines', () => {
    expect(canCreateCatalogueMedicine({ role: 'PHARMACY_ADMIN', pharmacyVerificationStatus: 'APPROVED' })).toBe(true)
    expect(canCreateCatalogueMedicine({ role: 'PHARMACY_ADMIN', pharmacyVerificationStatus: 'PENDING' })).toBe(false)
    expect(canCreateCatalogueMedicine({ role: 'PHARMACIST', pharmacyVerificationStatus: null })).toBe(false)
    expect(canCreateCatalogueMedicine({ role: 'ADMIN', pharmacyVerificationStatus: 'PENDING' })).toBe(true)
    const route = src('src/app/api/v1/pharmacies/[id]/inventory/import/route.ts')
    expect(route).toContain('pendingMedicines')
    expect(route).toContain('canCreateCatalogueMedicine')
  })
})

describe('HIGH23 medicine image: no AI fake packaging', () => {
  it('route has no AI generation and restricts + audits overwrite', () => {
    const route = src('src/app/api/v1/medicines/[id]/image/route.ts')
    expect(route).not.toContain('z-ai-web-dev-sdk')
    expect(route).not.toContain('images.generations')
    expect(route).toContain("verificationStatus !== 'APPROVED'")
    expect(route).toContain('MEDICINE_IMAGE_UPLOADED')
    expect(route).toContain('previousImageUrl')
  })
})

describe('HIGH23 prescription read access (least privilege)', () => {
  const rx = { patientId: 'p1', doctorId: 'd1', pharmacyId: 'ph1' }
  it('owner, prescribing doctor, routed pharmacy allowed', () => {
    expect(decidePrescriptionAccess({ role: 'PATIENT', patientId: 'p1', prescription: rx }).basis).toBe('PATIENT_OWNER')
    expect(decidePrescriptionAccess({ role: 'DOCTOR', doctorId: 'd1', prescription: rx }).basis).toBe('PRESCRIBING_DOCTOR')
    expect(decidePrescriptionAccess({ role: 'PHARMACIST', pharmacyId: 'ph1', prescription: rx }).basis).toBe('ROUTED_PHARMACY')
  })
  it('treating doctor/pharmacy need consent or live order', () => {
    expect(decidePrescriptionAccess({ role: 'DOCTOR', doctorId: 'd2', prescription: rx }).allowed).toBe(false)
    expect(decidePrescriptionAccess({ role: 'DOCTOR', doctorId: 'd2', prescription: rx, consentAllowed: true }).basis).toBe('CONSENT')
    expect(decidePrescriptionAccess({ role: 'PHARMACY_ADMIN', pharmacyId: 'ph2', prescription: rx }).allowed).toBe(false)
    expect(decidePrescriptionAccess({ role: 'PHARMACY_ADMIN', pharmacyId: 'ph2', prescription: rx, pharmacyHasLiveOrder: true }).basis).toBe('ORDER_PHARMACY')
    expect(decidePrescriptionAccess({ role: 'PHARMACY_ADMIN', pharmacyId: 'ph2', prescription: rx, consentAllowed: true }).basis).toBe('CONSENT')
  })
  it('strangers and other patients denied', () => {
    expect(decidePrescriptionAccess({ role: 'PATIENT', patientId: 'p2', prescription: rx }).allowed).toBe(false)
    expect(decidePrescriptionAccess({ role: 'DELIVERY_PARTNER', prescription: rx }).allowed).toBe(false)
    expect(decidePrescriptionAccess({ role: 'DOCTOR', doctorId: null, prescription: rx, consentAllowed: true }).allowed).toBe(false)
  })
  it('file read route grants via prescription + access-logs', () => {
    const route = src('src/app/api/v1/uploads/prescription/route.ts')
    expect(route).toContain('checkPrescriptionAccess')
    expect(route).toContain('logPrescriptionAccess')
  })
})
