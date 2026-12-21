// /api/v1/cold-chain/temp-logs — pharmacy storage temperature monitoring.
// POST (multipart): tempC, source, deviceId?, recordedAt?, medicineId?,
//   medicineBatchId?, pharmacyStockId?, file? (photo optional for routine
//   logs; required evidence photos live on order checkpoints).
//   An out-of-range reading quarantines the batch/stock scope and alerts
//   the pharmacy owner. A reading with no medicine/batch scope is stored
//   as UNKNOWN_RANGE (fridge log) and can never support a badge claim.
// GET: own pharmacy's logs (admin: ?pharmacyId=), newest first.
// Schema additions: ruralapp-180d-parts/B/schema-proposal.txt.

import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, fail, type MockSession, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { relay, channels, events } from '@/lib/realtime'
import {
  COLD_CHAIN_EVIDENCE_BUCKET,
  COLD_CHAIN_PHOTO_MAX_BYTES,
  COLD_CHAIN_SOURCES,
  assessReading,
  coldChainEvidenceObjectKey,
  coldChainRequirement,
  isPrivateEvidenceRef,
  makeEvidenceRef,
} from '@/lib/cold-chain'
import { validateAndSanitiseUpload, IMAGE_UPLOAD_KINDS } from '@/lib/upload-validation'
import { z } from 'zod'
import { parseQuery, idSchema, queryIntSchema } from '@/lib/validation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Resolve + verify the pharmacy a staff session operates (owner/member). */
async function resolveStaffPharmacy(session: MockSession) {
  if (session.role !== 'PHARMACY_ADMIN' && session.role !== 'PHARMACIST') return null
  const own = await db.pharmacy.findFirst({
    where: { OR: [{ userId: session.userId }, { ownerDoctor: { userId: session.userId } }] },
    select: { id: true, userId: true },
  })
  if (own) return own
  const member = await db.pharmacyMember.findFirst({
    where: { userId: session.userId },
    select: { pharmacy: { select: { id: true, userId: true } } },
  })
  if (member) return member.pharmacy
  if (session.pharmacyId) {
    // JWT claim is a fallback only; verify the pharmacy exists.
    return db.pharmacy.findUnique({
      where: { id: session.pharmacyId },
      select: { id: true, userId: true },
    })
  }
  return null
}

async function postHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (typeof dbx.coldChainTempLog?.create !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain temp-log storage is not migrated yet' }, 503)
  }

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('Multipart form data required')

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  let pharmacyId = String(form.get('pharmacyId') || '').trim() || null
  let pharmacyOwnerId: string | null = null
  if (isAdmin) {
    if (!pharmacyId) return badRequest('pharmacyId is required for admin temp logs')
    const pharmacy = await db.pharmacy.findUnique({
      where: { id: pharmacyId }, select: { id: true, userId: true },
    })
    if (!pharmacy) return badRequest('Pharmacy not found')
    pharmacyOwnerId = pharmacy.userId
  } else {
    const pharmacy = await resolveStaffPharmacy(session)
    if (!pharmacy) return fail({ code: 'FORBIDDEN', message: 'Pharmacy profile not found' }, 403)
    pharmacyId = pharmacy.id
    pharmacyOwnerId = pharmacy.userId
  }

  const tempC = Number(form.get('tempC'))
  const source = String(form.get('source') || 'MANUAL').toUpperCase()
  if (!(COLD_CHAIN_SOURCES as readonly string[]).includes(source)) {
    return badRequest('source must be MANUAL or DEVICE')
  }
  const deviceId = String(form.get('deviceId') || '').trim() || null
  if (source === 'DEVICE' && !deviceId) return badRequest('deviceId is required for DEVICE readings')
  const recordedAtRaw = String(form.get('recordedAt') || '').trim()
  const recordedAt = recordedAtRaw ? new Date(recordedAtRaw) : new Date()
  if (Number.isNaN(recordedAt.getTime())) return badRequest('recordedAt is not a valid time')
  const medicineId = String(form.get('medicineId') || '').trim() || null
  const medicineBatchId = String(form.get('medicineBatchId') || '').trim() || null
  const pharmacyStockId = String(form.get('pharmacyStockId') || '').trim() || null

  // Range from catalogue/batch when scoped; unscoped fridge logs stay
  // UNKNOWN_RANGE and cannot support any claim.
  let requirement = coldChainRequirement(null)
  if (medicineId || medicineBatchId) {
    const medicine = medicineId
      ? await dbx.medicine.findUnique({ where: { id: medicineId } }).catch(() => null)
      : null
    const batch = medicineBatchId
      ? await dbx.medicineBatch.findUnique({ where: { id: medicineBatchId } }).catch(() => null)
      : null
    if (medicineId && !medicine) return badRequest('Medicine not found')
    if (medicineBatchId && !batch) return badRequest('Medicine batch not found')
    requirement = coldChainRequirement(medicine, batch)
    if (requirement.configError) return badRequest(requirement.configError, 'COLD_CHAIN_CONFIG')
  }

  const { assessment, deviationC, reason } = assessReading({
    tempC, minC: requirement.minC, maxC: requirement.maxC, recordedAt,
  })
  if (assessment === 'INVALID_READING') return badRequest(reason || 'Invalid temperature reading')

  let photoRef: string | null = null
  const file = form.get('file')
  if (file instanceof File && file.size > 0) {
    if (file.size > COLD_CHAIN_PHOTO_MAX_BYTES) return badRequest('Photo too large (max 8MB)')
    // Shared validator (audit item 19): magic-byte + sharp + EXIF strip.
    const validated = await validateAndSanitiseUpload({
      buffer: Buffer.from(await file.arrayBuffer()),
      fileName: file.name,
      declaredContentType: file.type,
      maxBytes: COLD_CHAIN_PHOTO_MAX_BYTES,
      allowed: IMAGE_UPLOAD_KINDS,
    })
    if (!validated.ok) return badRequest('Photo must be a JPEG, PNG or WebP image')
    try {
      const stored = await putPrivateObject({
        bucket: COLD_CHAIN_EVIDENCE_BUCKET,
        key: coldChainEvidenceObjectKey(pharmacyId as string, validated.upload.ext, crypto.randomBytes(8).toString('hex')),
        body: validated.upload.body, contentType: validated.upload.contentType,
      })
      photoRef = makeEvidenceRef(stored.path)
    } catch (err) {
      if (err instanceof StorageNotConfigured) {
        return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
      }
      return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
    }
  }

  let log
  try {
    log = await dbx.coldChainTempLog.create({
      data: {
        pharmacyId, medicineId, medicineBatchId, pharmacyStockId,
        tempC, source, deviceId, photoRef,
        recordedBy: session.userId, recordedAt, assessment, deviationC,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain temp-log storage is not migrated yet' }, 503)
    }
    throw err
  }

  const isExcursion = assessment === 'EXCURSION_HIGH' || assessment === 'EXCURSION_LOW'
  let quarantine: any = null
  if (isExcursion && (medicineBatchId || pharmacyStockId)) {
    quarantine = await dbx.coldChainQuarantine.findFirst({
      where: {
        pharmacyId, status: 'QUARANTINED',
        ...(medicineBatchId ? { medicineBatchId } : { pharmacyStockId }),
      },
      orderBy: { createdAt: 'desc' },
    }).catch(() => null)
    if (!quarantine) {
      quarantine = await dbx.coldChainQuarantine.create({
        data: {
          pharmacyId, medicineBatchId, pharmacyStockId, status: 'QUARANTINED',
          reason: `Storage excursion: ${tempC}°C (range ${requirement.minC}–${requirement.maxC}°C, deviation ${deviationC}°C)`,
          tempLogId: log.id,
        },
      }).catch(() => null)
    }
  }
  if (isExcursion && pharmacyOwnerId) {
    await db.notification.create({
      data: {
        userId: pharmacyOwnerId,
        type: 'COLD_CHAIN_EXCURSION',
        title: 'Cold-Chain Excursion in Storage',
        message: `Storage reading ${tempC}°C is outside ${requirement.minC}–${requirement.maxC}°C. ` +
          'Affected stock is quarantined pending a pharmacist decision.',
        data: JSON.stringify({ tempLogId: log.id, quarantineId: quarantine?.id ?? null }),
      },
    }).catch(() => {})
    await relay({
      channel: channels.user(pharmacyOwnerId),
      event: events.NOTIFICATION,
      payload: { type: 'COLD_CHAIN_EXCURSION', tempLogId: log.id },
    }).catch(() => {})
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: isExcursion ? 'COLD_CHAIN_EXCURSION' : 'COLD_CHAIN_TEMP_LOG',
      resourceType: 'Pharmacy', resourceId: pharmacyId,
      metadata: JSON.stringify({
        tempLogId: log.id, tempC, source, deviceId, assessment, deviationC,
        medicineId, medicineBatchId, pharmacyStockId, quarantineId: quarantine?.id ?? null,
      }),
    },
  }).catch(() => undefined)

  return ok({
    log: {
      id: log.id, tempC, source, assessment, deviationC,
      recordedAt: log.recordedAt, hasPhoto: isPrivateEvidenceRef(photoRef),
    },
    excursion: isExcursion,
    quarantine: quarantine ? { id: quarantine.id, status: quarantine.status } : null,
  }, 201)
}

const getQuerySchema = z.object({
  pharmacyId: idSchema.optional(),
  limit: queryIntSchema(1, 200).optional(),
})

async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  let pharmacyId = parsedQuery.data.pharmacyId ?? null
  if (!isAdmin) {
    const pharmacy = await resolveStaffPharmacy(session)
    if (!pharmacy) return fail({ code: 'FORBIDDEN', message: 'Pharmacy profile not found' }, 403)
    pharmacyId = pharmacy.id
  }

  let logs: any[]
  try {
    logs = await dbx.coldChainTempLog.findMany({
      where: pharmacyId ? { pharmacyId } : {},
      orderBy: { recordedAt: 'desc' },
      take: parsedQuery.data.limit ?? 100,
    })
  } catch (err) {
    if (isSchemaPendingError(err) || typeof dbx.coldChainTempLog?.findMany !== 'function') {
      return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain temp-log storage is not migrated yet' }, 503)
    }
    throw err
  }

  return ok({
    items: logs.map((l: any) => ({
      id: l.id, pharmacyId: l.pharmacyId, medicineId: l.medicineId,
      medicineBatchId: l.medicineBatchId, pharmacyStockId: l.pharmacyStockId,
      tempC: l.tempC, source: l.source, deviceId: l.deviceId,
      assessment: l.assessment, deviationC: l.deviationC,
      recordedBy: l.recordedBy, recordedAt: l.recordedAt,
      hasPhoto: isPrivateEvidenceRef(l.photoRef),
    })),
  })
}

export const POST = withObservability({ name: 'cold-chain.temp-logs.post' }, postHandler)
export const GET = withObservability({ name: 'cold-chain.temp-logs.get' }, getHandler)
