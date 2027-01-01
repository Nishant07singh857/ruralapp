import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fail, notFound, unauthorized, getSession } from '@/lib/api'
import { extractPrescriptionStoragePath, pharmacyFeedEligibility } from '@/lib/broadcast'
import { logPrescriptionAccess } from '@/lib/prescription-read-access'
import { getSignedReadUrl, StorageNotConfigured } from '@/lib/storage'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const getParamsSchema = z.object({
  id: idSchema,
})

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// GET /api/v1/medicine-requests/[id]/prescription-photo
// Parchi photo for the pharmacy feed: redirects to a short-lived signed
// URL, but ONLY for the patient owner, an admin, or a pharmacy that is
// broadcast-targeted / already responded / parchi-feed eligible (inside
// the request radius). Everyone else gets 404 — the photo's existence
// is not revealed. Pharmacy reads are access-logged (PARCHI_FEED).
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const request = await db.medicineRequest.findUnique({
    where: { id },
    select: {
      id: true, patientId: true, prescriptionId: true, status: true,
      radiusKm: true, latitude: true, longitude: true, pincode: true, expiresAt: true,
      broadcastTargets: { select: { pharmacyId: true } },
      responses: { select: { pharmacyId: true } },
    },
  })
  if (!request?.prescriptionId) return notFound('Prescription photo not found')

  let allowed = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  let basis: 'ADMIN' | 'PATIENT_OWNER' | 'PARCHI_FEED' = 'ADMIN'
  if (!allowed && session.role === 'PATIENT') {
    const patientId = session.patientId
      || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    allowed = !!patientId && request.patientId === patientId
    basis = 'PATIENT_OWNER'
  }
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    const pharmacyProfile = await db.pharmacy.findUnique({
      where: session.pharmacyId ? { id: session.pharmacyId } : { userId: session.userId },
      select: { id: true, latitude: true, longitude: true, pincode: true, city: true, verificationStatus: true },
    })
    if (pharmacyProfile) {
      const targeted = request.broadcastTargets.some((t) => t.pharmacyId === pharmacyProfile.id)
      const responded = request.responses.some((r) => r.pharmacyId === pharmacyProfile.id)
      allowed = targeted || responded || pharmacyFeedEligibility(request, pharmacyProfile).eligible
      basis = 'PARCHI_FEED'
    }
  }
  if (!allowed) return notFound('Prescription photo not found')

  const prescription = await db.prescription.findUnique({
    where: { id: request.prescriptionId },
    select: { id: true, documentUrl: true },
  })
  if (!prescription) return notFound('Prescription photo not found')

  const doc = await (db as any).prescriptionDocument
    .findFirst({
      where: { prescriptionId: prescription.id },
      orderBy: { createdAt: 'desc' },
      select: { storagePath: true },
    })
    .catch(() => null)
  const storagePath = doc?.storagePath || extractPrescriptionStoragePath(prescription.documentUrl)
  if (!storagePath) return notFound('Prescription photo not found')

  if (basis !== 'PATIENT_OWNER') {
    await logPrescriptionAccess({
      prescriptionId: prescription.id, actorId: session.userId, actorRole: session.role,
      basis, action: 'FILE_READ',
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    })
  }

  try {
    const signedUrl = await getSignedReadUrl('prescriptions', storagePath, 300)
    return NextResponse.redirect(new URL(signedUrl, req.nextUrl.origin))
  } catch (err) {
    if (err instanceof StorageNotConfigured) {
      return fail({ code: err.code, message: 'Private file storage is not configured on this server' }, 503)
    }
    return fail({ code: 'STORAGE_ERROR', message: 'Could not create signed URL' }, 502)
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
