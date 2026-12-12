import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { getInsuranceConfig, DOCUMENT_TYPES } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', webp: 'image/webp',
}
const MAX_BYTES = 10 * 1024 * 1024

// POST /api/v1/insurance/documents — multipart: file, docType, and
// exactly one of claimId / preAuthId. Stored in the PRIVATE
// insurance-docs bucket (src/lib/storage.ts pattern); only the object
// key is persisted, never a public URL. Ownership enforced on the
// parent claim/pre-auth.
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('Multipart form data required')
  const file = form.get('file')
  const docType = String(form.get('docType') || '')
  const claimId = String(form.get('claimId') || '') || null
  const preAuthId = String(form.get('preAuthId') || '') || null

  if (!(file instanceof File)) return badRequest('`file` field is required')
  if (!(DOCUMENT_TYPES as readonly string[]).includes(docType)) {
    return badRequest(`docType must be one of: ${DOCUMENT_TYPES.join(', ')}`)
  }
  if (Boolean(claimId) === Boolean(preAuthId)) {
    return badRequest('Provide exactly one of claimId or preAuthId')
  }
  if (file.size === 0) return badRequest('File is empty')
  if (file.size > MAX_BYTES) return badRequest('File too large (max 10MB)')
  const rawExt = (file.name.split('.').pop() || '').toLowerCase()
  const contentType = CONTENT_TYPES[rawExt]
  if (!contentType) return badRequest('Only PDF or image documents are allowed (pdf, png, jpg, webp)')

  let parent: any
  try {
    parent = claimId
      ? await dbx.insuranceClaim.findFirst({
          where: { id: claimId, patientId: session.patientId },
          select: { id: true, status: true },
        })
      : await dbx.insurancePreAuth.findFirst({
          where: { id: preAuthId, patientId: session.patientId },
          select: { id: true, status: true },
        })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
  if (!parent) return notFound(claimId ? 'Claim not found' : 'Pre-auth not found')
  if (['CANCELLED', 'CLOSED', 'REJECTED'].includes(parent.status)) {
    return badRequest(`Documents cannot be added while status is ${parent.status}`, 'DOCUMENTS_CLOSED')
  }

  const bucket = getInsuranceConfig().documentsBucket
  const key = `${session.patientId}/${claimId || preAuthId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${rawExt}`

  let stored
  try {
    stored = await putPrivateObject({
      bucket, key,
      body: Buffer.from(await file.arrayBuffer()),
      contentType,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    console.error('[insurance.documents] storage failed:', err instanceof Error ? err.message : err)
    return fail({ code: 'STORAGE_ERROR', message: 'Upload failed, please retry' }, 502)
  }

  let document: any
  try {
    document = await dbx.insuranceDocument.create({
      data: {
        claimId, preAuthId, docType,
        storageBucket: bucket,
        storageKey: stored.path,
        fileName: file.name.slice(0, 200),
        mimeType: contentType,
        sizeBytes: file.size,
        status: 'UPLOADED',
        uploadedBy: session.userId,
      },
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      // File is stored but cannot be linked until migration; record the
      // key in the audit log so it is recoverable, fail honestly.
      await db.auditLog.create({
        data: {
          actorId: session.userId, actorRole: session.role,
          action: 'INSURANCE_DOCUMENT_ORPHANED',
          resourceType: claimId ? 'InsuranceClaim' : 'InsurancePreAuth',
          resourceId: claimId || preAuthId,
          metadata: JSON.stringify({ bucket, key: stored.path, docType }),
        },
      }).catch(() => undefined)
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance documents are not migrated yet' }, 503)
    }
    throw err
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'INSURANCE_DOCUMENT_UPLOADED',
      resourceType: claimId ? 'InsuranceClaim' : 'InsurancePreAuth',
      resourceId: claimId || preAuthId,
      metadata: JSON.stringify({ documentId: document.id, docType }),
    },
  }).catch(() => undefined)

  return ok({
    document: {
      id: document.id, docType: document.docType, fileName: document.fileName,
      mimeType: document.mimeType, sizeBytes: document.sizeBytes,
      status: document.status, createdAt: document.createdAt,
    },
  }, 201)
}
