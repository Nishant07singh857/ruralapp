import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, forbidden, unauthorized, getSession } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import {
  anonymizeRequestForPharmacy,
  canRevealPatientToPharmacy,
  broadcastSummary,
  pharmacyFeedEligibility,
  shapeRankedResponses,
} from '@/lib/broadcast'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/medicine-requests/[id] — detail with ranked responses.
// Patient owner / admin: full request + responses ranked by
// price/distance/response-time/rating (src/lib/broadcast.ts) + broadcast
// summary (targets, 30-min response SLA).
// Pharmacy: broadcast-targeted, already responded, or parchi-feed
// eligible (inside the request radius — pharmacyFeedEligibility);
// anonymized (no patient name/phone/address/exact geo) until the patient
// selects its response, after which patient contact is revealed.
async function GETHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return unauthorized('Authentication required')
  const parsedParams = parseParams(await params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const request = await db.medicineRequest.findUnique({
    where: { id },
    include: {
      patient: { include: { user: { select: safeUserSelect } } },
      responses: {
        include: {
          pharmacy: {
            select: {
              id: true, name: true, ownerName: true, address: true, pincode: true,
              city: true, state: true, latitude: true, longitude: true,
              operatingHours: true, rating: true, verificationStatus: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
      broadcastTargets: {
        select: { id: true, pharmacyId: true, distanceKm: true, matchType: true, status: true, notifiedAt: true, expiresAt: true, respondedAt: true },
      },
    },
  })
  if (!request) return notFound('Medicine request not found')

  // Authoritative Rx flag for the cart/checkout gate. A free-text
  // request (no catalogue medicine) or a deleted medicine fails
  // CLOSED (prescriptionRequired: true) — never silently OTC.
  const linkedMedicine = request.medicineId
    ? await db.medicine.findUnique({
        where: { id: request.medicineId },
        select: { prescriptionRequired: true, schedule: true },
      })
    : null
  const rxInfo = {
    prescriptionRequired: linkedMedicine
      ? Boolean(linkedMedicine.prescriptionRequired) ||
        /^(h|h1|x|schedule)/i.test(linkedMedicine.schedule ?? '')
      : true,
    schedule: linkedMedicine?.schedule ?? null,
  }

  if (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
    return ok({
      request: {
        ...request,
        ...rxInfo,
        responses: shapeRankedResponses(request),
        broadcast: broadcastSummary(request),
      },
    })
  }

  if (session.role === 'PATIENT') {
    const patientId = session.patientId
      || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!patientId || request.patientId !== patientId) return notFound('Medicine request not found')
    return ok({
      request: {
        ...request,
        ...rxInfo,
        responses: shapeRankedResponses(request),
        broadcast: broadcastSummary(request),
      },
    })
  }

  if (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST') {
    const pharmacyProfile = await db.pharmacy.findUnique({
      where: session.pharmacyId ? { id: session.pharmacyId } : { userId: session.userId },
      select: { id: true, latitude: true, longitude: true, pincode: true, city: true, verificationStatus: true },
    })
    const pharmacyId = pharmacyProfile?.id
    if (!pharmacyId) return forbidden('Pharmacy profile not found')
    const myTarget = (request.broadcastTargets || []).find((t: any) => t.pharmacyId === pharmacyId)
    const myResponse = (request.responses || []).find((r: any) => r.pharmacyId === pharmacyId)
    const feed = pharmacyFeedEligibility(request, pharmacyProfile)
    if (!myTarget && !myResponse && !feed.eligible) {
      return forbidden('This request is outside your parchi feed radius')
    }
    return ok({
      request: {
        ...anonymizeRequestForPharmacy(request, {
          distanceKm: myTarget?.distanceKm ?? feed.distanceKm,
          revealPatient: canRevealPatientToPharmacy(request, pharmacyId),
          prescriptionPhotoUrl: request.prescriptionId
            ? `/api/v1/medicine-requests/${request.id}/prescription-photo`
            : null,
        }),
        feedVia: myTarget ? 'TARGETED' : feed.via,
        myTargetStatus: myTarget?.status ?? null,
        myResponse: myResponse ?? null,
        // Compat: pharmacy UI derives 'already responded' from responses[].
        responses: myResponse ? [myResponse] : [],
        broadcast: broadcastSummary(request),
      },
    })
  }

  return notFound('Medicine request not found')
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
