// POST /api/v1/cold-chain/orders/[id]/evidence — record one checkpoint
// evidence entry (multipart: checkpoint, tempC, source, deviceId?,
// recordedAt?, file). Photo is REQUIRED and stored privately
// (bucket cold-chain-evidence); only the private reference is persisted.
//
// Who may record what:
//   STORAGE / DISPATCH — pharmacist/staff of the fulfilling pharmacy
//   HANDOVER           — the assigned delivery partner (or pharmacy
//                        staff for pickup orders)
// Admin may record any checkpoint (support/rectification, audited).
//
// An out-of-range reading is recorded honestly, quarantines the order
// parcel, alerts the pharmacy owner and is audit-logged — it is never
// rejected as "invalid" just for being an excursion. Implausible
// readings (sensor/entry errors) are rejected before storage.
// Schema additions: ruralapp-180d-parts/B/schema-proposal.txt.

import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { relay, channels, events } from '@/lib/realtime'
import {
  COLD_CHAIN_CHECKPOINTS,
  COLD_CHAIN_EVIDENCE_BUCKET,
  COLD_CHAIN_PHOTO_MAX_BYTES,
  COLD_CHAIN_SOURCES,
  assessReading,
  coldChainEvidenceObjectKey,
  makeEvidenceRef,
  orderColdChainRequirement,
} from '@/lib/cold-chain'
import { validateAndSanitiseUpload, IMAGE_UPLOAD_KINDS } from '@/lib/upload-validation'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { log } from '@/lib/logger'

const paramsSchema = z.object({ id: idSchema })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, [
    'PHARMACY_ADMIN', 'PHARMACIST', 'DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN',
  ])
  if (!gate.session) return gate.response
  const session = gate.session

  // Fail closed before accepting a photo we cannot link to evidence.
  if (typeof dbx.coldChainEvidence?.create !== 'function') {
    return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain evidence storage is not migrated yet' }, 503)
  }

  const order = await dbx.order.findUnique({
    where: { id },
    include: {
      items: { include: { medicine: true } },
      pharmacy: { select: { id: true, userId: true } },
      delivery: { select: { partnerId: true, status: true } },
    },
  })
  if (!order) return notFound('Order not found')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('Multipart form data required')
  const checkpoint = String(form.get('checkpoint') || '').toUpperCase()
  if (!(COLD_CHAIN_CHECKPOINTS as readonly string[]).includes(checkpoint)) {
    return badRequest(`checkpoint must be one of: ${COLD_CHAIN_CHECKPOINTS.join(', ')}`)
  }
  const source = String(form.get('source') || 'MANUAL').toUpperCase()
  if (!(COLD_CHAIN_SOURCES as readonly string[]).includes(source)) {
    return badRequest('source must be MANUAL or DEVICE')
  }
  const deviceId = String(form.get('deviceId') || '').trim() || null
  if (source === 'DEVICE' && !deviceId) return badRequest('deviceId is required for DEVICE readings')
  const tempC = Number(form.get('tempC'))
  const recordedAtRaw = String(form.get('recordedAt') || '').trim()
  const recordedAt = recordedAtRaw ? new Date(recordedAtRaw) : new Date()
  if (Number.isNaN(recordedAt.getTime())) return badRequest('recordedAt is not a valid time')

  // Ownership per checkpoint.
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  let isPharmacyStaff = false
  if (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST') {
    isPharmacyStaff =
      session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
    if (!isPharmacyStaff) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: order.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      isPharmacyStaff = !!member
    }
  }
  const isAssignedPartner =
    session.role === 'DELIVERY_PARTNER' && order.delivery?.partnerId === session.userId
  const allowed =
    isAdmin ||
    (checkpoint === 'HANDOVER' ? isAssignedPartner || isPharmacyStaff : isPharmacyStaff)
  if (!allowed) return notFound('Order not found')

  const requirement = orderColdChainRequirement(
    (order.items || []).map((i: any) => ({ medicine: i.medicine })),
  )
  if (!requirement.required) {
    return badRequest('This order has no cold-chain items — evidence is not applicable', 'COLD_CHAIN_NOT_REQUIRED')
  }
  if (requirement.configError) {
    return badRequest(requirement.configError, 'COLD_CHAIN_CONFIG')
  }

  const { assessment, deviationC, reason } = assessReading({
    tempC, minC: requirement.minC, maxC: requirement.maxC, recordedAt,
  })
  if (assessment === 'INVALID_READING') return badRequest(reason || 'Invalid temperature reading')

  const file = form.get('file')
  if (!(file instanceof File)) return badRequest('Evidence photo (`file`) is required for every checkpoint')
  if (file.size > COLD_CHAIN_PHOTO_MAX_BYTES) return badRequest('Photo too large (max 8MB)')
  // Shared validator (audit item 19): magic-byte + sharp + EXIF strip,
  // replacing the old sniff-only check that stored raw bytes.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: COLD_CHAIN_PHOTO_MAX_BYTES,
    allowed: IMAGE_UPLOAD_KINDS,
  })
  if (!validated.ok) return badRequest('Evidence photo must be a JPEG, PNG or WebP image')

  const key = coldChainEvidenceObjectKey(id, validated.upload.ext, crypto.randomBytes(8).toString('hex'))
  let stored
  try {
    stored = await putPrivateObject({
      bucket: COLD_CHAIN_EVIDENCE_BUCKET, key, body: validated.upload.body, contentType: validated.upload.contentType,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[cold-chain.evidence] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  let entry
  try {
    entry = await dbx.coldChainEvidence.create({
      data: {
        orderId: id,
        pharmacyId: order.pharmacyId,
        checkpoint,
        tempC,
        source,
        deviceId,
        photoRef: makeEvidenceRef(stored.path),
        recordedBy: session.userId,
        recordedAt,
        assessment,
        deviationC,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      await db.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role,
          action: 'COLD_CHAIN_EVIDENCE_ORPHANED', resourceType: 'Order', resourceId: id,
          metadata: JSON.stringify({ checkpoint, bucket: COLD_CHAIN_EVIDENCE_BUCKET, path: stored.path }),
        },
      }).catch(() => undefined)
      return fail({ code: 'SCHEMA_PENDING', message: 'Cold-chain evidence storage is not migrated yet' }, 503)
    }
    throw err
  }

  const isExcursion = assessment === 'EXCURSION_HIGH' || assessment === 'EXCURSION_LOW'
  let quarantine: any = null
  if (isExcursion) {
    // Quarantine the parcel + alert. Existing open quarantine is reused.
    quarantine = await dbx.coldChainQuarantine.findFirst({
      where: { orderId: id, status: 'QUARANTINED' },
      orderBy: { createdAt: 'desc' },
    }).catch(() => null)
    if (!quarantine) {
      quarantine = await dbx.coldChainQuarantine.create({
        data: {
          pharmacyId: order.pharmacyId,
          orderId: id,
          status: 'QUARANTINED',
          reason: `${checkpoint} excursion: ${tempC}°C (range ${requirement.minC}–${requirement.maxC}°C, deviation ${deviationC}°C)`,
          evidenceId: entry.id,
        },
      }).catch(() => null)
    }
    if (order.pharmacy?.userId) {
      await db.notification.create({
        data: {
          userId: order.pharmacy.userId,
          type: 'COLD_CHAIN_EXCURSION',
          title: 'Cold-Chain Excursion — Parcel Quarantined',
          message: `Order ${order.orderCode}: ${checkpoint} reading ${tempC}°C is outside ` +
            `${requirement.minC}–${requirement.maxC}°C. Pharmacist decision required before dispatch.`,
          data: JSON.stringify({ orderId: id, checkpoint, quarantineId: quarantine?.id ?? null }),
        },
      }).catch(() => {})
      await relay({
        channel: channels.user(order.pharmacy.userId),
        event: events.NOTIFICATION,
        payload: { type: 'COLD_CHAIN_EXCURSION', orderId: id, checkpoint },
      }).catch(() => {})
    }
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: isExcursion ? 'COLD_CHAIN_EXCURSION' : 'COLD_CHAIN_EVIDENCE',
      resourceType: 'Order', resourceId: id,
      metadata: JSON.stringify({
        orderCode: order.orderCode, checkpoint, tempC, source, deviceId,
        assessment, deviationC, evidenceId: entry.id, quarantineId: quarantine?.id ?? null,
      }),
    },
  }).catch(() => undefined)

  return ok({
    evidence: {
      id: entry.id, checkpoint, tempC, source, assessment, deviationC,
      recordedAt: entry.recordedAt, hasPhoto: true,
    },
    excursion: isExcursion,
    quarantine: quarantine ? { id: quarantine.id, status: quarantine.status } : null,
    dispatchBlocked: isExcursion && checkpoint !== 'HANDOVER',
  }, 201)
}

export const POST = withObservability({ name: 'cold-chain.evidence.post' }, postHandler)
