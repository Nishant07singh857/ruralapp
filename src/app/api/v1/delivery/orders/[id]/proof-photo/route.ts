import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, fail, roleGate, sessionGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { putPrivateObject, getSignedReadUrl, StorageNotConfigured } from '@/lib/storage'
import { dbx, isSchemaPendingError } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { validateAndSanitiseUpload, IMAGE_UPLOAD_KINDS } from '@/lib/upload-validation'
import { log } from '@/lib/logger'

const paramsSchema = z.object({ id: idSchema })
const BUCKET = 'delivery-proof'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// POST /api/v1/delivery/orders/[id]/proof-photo — multipart `file`.
// Assigned partner uploads a proof-of-delivery photo (parcel at door /
// handed over). Stored privately via src/lib/storage.ts; only the
// object path is persisted on Delivery.proofPhotoPath. Allowed from
// IN_TRANSIT onward (incl. shortly after DELIVERED).
async function postHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['DELIVERY_PARTNER', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session

  const order = await db.order.findUnique({
    where: { id },
    select: { id: true, orderCode: true, delivery: { select: { id: true, partnerId: true, status: true } } },
  })
  if (!order || !order.delivery) return notFound('Order not found')
  if (session.role !== 'ADMIN' && order.delivery.partnerId !== session.userId) {
    return notFound('Order not found')
  }
  if (!['IN_TRANSIT', 'ARRIVED', 'DELIVERED'].includes(order.delivery.status)) {
    return badRequest(`Proof photo is not accepted while delivery is ${order.delivery.status}`, 'PROOF_TOO_EARLY')
  }

  const form = await req.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return badRequest('`file` field is required')
  const MAX_MB = 8
  if (file.size > MAX_MB * 1024 * 1024) return badRequest(`File too large (max ${MAX_MB}MB)`)
  // Shared validator (audit item 19): magic-byte sniff + sharp decode +
  // EXIF/GPS strip. Client file.type/name are never trusted for the
  // stored extension or content type — both are server-derived.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: MAX_MB * 1024 * 1024,
    allowed: IMAGE_UPLOAD_KINDS,
  })
  if (!validated.ok) return badRequest(validated.error)
  const key = `${id}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${validated.upload.ext}`

  let stored
  try {
    stored = await putPrivateObject({
      bucket: BUCKET,
      key,
      body: validated.upload.body,
      contentType: validated.upload.contentType,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[delivery.proof-photo] storage failed:', err: err instanceof Error ? err.message : err })
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  try {
    await dbx.delivery.update({
      where: { orderId: id },
      data: { proofPhotoPath: stored.path, proofPhotoBucket: BUCKET },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      // Photo is stored but cannot be linked until migration; record
      // the path in the audit log so it is recoverable, fail honestly.
      await db.auditLog.create({
        data: {
          actorId: session.userId,
          actorRole: session.role,
          action: 'DELIVERY_PROOF_PHOTO_ORPHANED',
          resourceType: 'Order',
          resourceId: id,
          metadata: JSON.stringify({ orderCode: order.orderCode, bucket: BUCKET, path: stored.path }),
        },
      }).catch(() => undefined)
      return fail({ code: 'SCHEMA_PENDING', message: 'Proof photo storage is not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'DELIVERY_PROOF_PHOTO',
      resourceType: 'Order',
      resourceId: id,
      metadata: JSON.stringify({ orderCode: order.orderCode, bucket: BUCKET, size: validated.upload.sizeBytes }),
    },
  }).catch(() => undefined)

  return ok({ path: stored.path, bucket: BUCKET, signedUrl: stored.signedUrl, signedUrlExpiresAt: stored.signedUrlExpiresAt })
}

// GET /api/v1/delivery/orders/[id]/proof-photo — short-lived signed
// read URL for the owning patient, fulfilling pharmacy, assigned
// partner, or admin. Everyone else: 404.
async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const order = await db.order.findUnique({
    where: { id },
    select: {
      id: true, patientId: true, pharmacyId: true,
      pharmacy: { select: { userId: true } },
      delivery: { select: { partnerId: true } },
    },
  })
  if (!order) return notFound('Order not found')
  let allowed = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!allowed && session.role === 'PATIENT') {
    const patientId = session.patientId ||
      (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    allowed = !!patientId && order.patientId === patientId
  }
  if (!allowed && session.role === 'DELIVERY_PARTNER') allowed = order.delivery?.partnerId === session.userId
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    allowed = session.pharmacyId === order.pharmacyId || order.pharmacy?.userId === session.userId
  }
  if (!allowed) return notFound('Order not found')

  let proof: { proofPhotoPath: string | null; proofPhotoBucket: string | null } | null
  try {
    proof = await dbx.delivery.findUnique({
      where: { orderId: id },
      select: { proofPhotoPath: true, proofPhotoBucket: true },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Proof photo storage is not migrated yet' }, 503)
    }
    throw err
  }
  if (!proof?.proofPhotoPath) return notFound('No proof photo for this delivery')
  try {
    const signedUrl = await getSignedReadUrl(proof.proofPhotoBucket || BUCKET, proof.proofPhotoPath, 300)
    return ok({ signedUrl, expiresInSec: 300 })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    throw err
  }
}

export const POST = withObservability({ name: 'delivery.proofPhoto.post' }, postHandler)
export const GET = withObservability({ name: 'delivery.proofPhoto.get' }, getHandler)
