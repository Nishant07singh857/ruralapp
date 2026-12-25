import { NextRequest } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok, badRequest, fail, notFound, requireSession } from '@/lib/api'
import { putPrivateObject, StorageNotConfigured } from '@/lib/storage'
import { getInsuranceConfig, DOCUMENT_TYPES } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'
import { validateAndSanitiseUpload } from '@/lib/upload-validation'
import { z } from 'zod'
import { validateInput, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

// Text form fields (the file itself is checked below + by the upload
// validator). Exactly one parent id, docType from the closed list.
const formFieldsSchema = z
  .object({
    docType: z.enum(DOCUMENT_TYPES, {
      message: `docType must be one of: ${DOCUMENT_TYPES.join(', ')}`,
    }),
    claimId: idSchema.optional(),
    preAuthId: idSchema.optional(),
  })
  .refine((v) => Boolean(v.claimId) !== Boolean(v.preAuthId), {
    message: 'Provide exactly one of claimId or preAuthId',
  })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const MAX_BYTES = 10 * 1024 * 1024

// POST /api/v1/insurance/documents — multipart: file, docType, and
// exactly one of claimId / preAuthId. Stored in the PRIVATE
// insurance-docs bucket (src/lib/storage.ts pattern); only the object
// key is persisted, never a public URL. Ownership enforced on the
// parent claim/pre-auth.
async function POSTHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const form = await req.formData().catch(() => null)
  if (!form) return badRequest('Multipart form data required')
  const file = form.get('file')
  if (!(file instanceof File)) return badRequest('`file` field is required')
  const fields = validateInput(formFieldsSchema, {
    docType: String(form.get('docType') || ''),
    claimId: String(form.get('claimId') || '') || undefined,
    preAuthId: String(form.get('preAuthId') || '') || undefined,
  })
  if (!fields.ok) return fields.response
  const { docType } = fields.data
  const claimId = fields.data.claimId ?? null
  const preAuthId = fields.data.preAuthId ?? null
  if (file.size === 0) return badRequest('File is empty')
  if (file.size > MAX_BYTES) return badRequest('File too large (max 10MB)')
  // Magic-byte + declared-type/extension agreement + image decode, with
  // EXIF/GPS stripped by re-encode. Extension alone is never trusted
  // (HIGH 23): a renamed executable/HTML file is rejected here.
  const validated = await validateAndSanitiseUpload({
    buffer: Buffer.from(await file.arrayBuffer()),
    fileName: file.name,
    declaredContentType: file.type,
    maxBytes: MAX_BYTES,
  })
  if (!validated.ok) return badRequest(validated.error)
  const { ext: rawExt, contentType, body: uploadBody, sizeBytes: uploadSize } = validated.upload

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
  if (['CANCELLED', 'CLOSED', 'REJECTED', 'APPROVED', 'PARTIALLY_APPROVED', 'SETTLED'].includes(parent.status)) {
    return badRequest(`Documents cannot be added while status is ${parent.status}`, 'DOCUMENTS_CLOSED')
  }

  const bucket = getInsuranceConfig().documentsBucket
  const key = `${session.patientId}/${claimId || preAuthId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${rawExt}`

  let stored
  try {
    stored = await putPrivateObject({
      bucket, key,
      body: uploadBody,
      contentType,
    })
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    log.error({ msg: '[insurance.documents] storage failed:', err: err instanceof Error ? err.message : err })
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
        sizeBytes: uploadSize,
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

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
