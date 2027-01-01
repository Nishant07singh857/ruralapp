import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, roleGate } from '@/lib/api'
import { safeUserSelect } from '@/lib/safe-user'
import { withObservability } from '@/lib/with-observability'
import { randomUUID } from 'crypto'
import { ROLES } from '@/lib/constants'
import {
  anonymizeRequestForPharmacy,
  canRevealPatientToPharmacy,
  broadcastMedicineRequest,
  broadcastSummary,
  normalizeRadiusKm,
  pharmacyFeedEligibility,
  responseDueAt,
  shapeRankedResponses,
} from '@/lib/broadcast'
import { z } from 'zod'
import { parseBody, idSchema, intSchema, latitudeSchema, longTextSchema, longitudeSchema, pincodeSchema, scalarSchema, shortTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const createMedRequestHandlerBodySchema = z.object({
  medicineName: scalarSchema.nullable().optional(),
  quantity: intSchema.nullable().optional(),
  idempotencyKey: scalarSchema.nullable().optional(),
  familyMemberId: z.union([z.literal(''), idSchema]).nullable().optional(),
  medicineId: z.union([z.literal(''), idSchema]).nullable().optional(),
  prescriptionId: z.union([z.literal(''), idSchema]).nullable().optional(),
  radiusKm: intSchema.nullable().optional(),
  lat: latitudeSchema.nullable().optional(),
  lng: longitudeSchema.nullable().optional(),
  pincode: z.union([z.literal(''), pincodeSchema]).nullable().optional(),
  city: shortTextSchema.nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  expiresAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


export const runtime = 'nodejs'

const pharmacySelect = {
  id: true, name: true, address: true, city: true, rating: true, verificationStatus: true,
} as const

const requestInclude = {
  patient: { include: { user: { select: safeUserSelect } } },
  responses: { include: { pharmacy: { select: pharmacySelect } } },
  broadcastTargets: {
    select: { id: true, pharmacyId: true, distanceKm: true, matchType: true, status: true, notifiedAt: true, expiresAt: true, respondedAt: true },
  },
} as const

// GET /api/v1/medicine-requests
// Patient sees own (full, responses ranked); admin sees all. Pharmacy =
// parchi feed: requests it was broadcast-targeted for or responded to,
// PLUS every OPEN/RESPONDED request whose radius (min 50 km, up to
// Poora India) covers this pharmacy — anonymized (name/number only
// after the patient selects its response), with distance and an
// eligibility-gated parchi photo URL. See pharmacyFeedEligibility.
async function GETHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'SUPER_ADMIN', 'DOCTOR'])
  if (!gate.session) return gate.response
  const session = gate.session

  // Fail closed: missing profile id => 403, never the full table. DOCTOR has
  // no scoping relation on MedicineRequest, so it is denied.
  const where: any = {}
  let pharmacyId: string | null = null
  let pharmacyProfile: { id: string; latitude: number | null; longitude: number | null; pincode: string | null; city: string | null; verificationStatus: string } | null = null
  if (session.role === ROLES.PATIENT) {
    const patientId = session.patientId
      || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    if (!patientId) return forbidden('Patient profile not found')
    where.patientId = patientId
  } else if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) {
    pharmacyProfile = await db.pharmacy.findUnique({
      where: session.pharmacyId ? { id: session.pharmacyId } : { userId: session.userId },
      select: { id: true, latitude: true, longitude: true, pincode: true, city: true, verificationStatus: true },
    })
    pharmacyId = pharmacyProfile?.id || null
    if (!pharmacyId) return forbidden('Pharmacy profile not found')
    where.OR = [
      { broadcastTargets: { some: { pharmacyId } } },
      { responses: { some: { pharmacyId } } },
      // Feed candidates; radius/geo/pincode eligibility filtered below.
      { status: { in: ['OPEN', 'RESPONDED'] } },
    ]
  } else if (session.role === ROLES.DOCTOR) {
    return forbidden('Medicine requests are not available for this role')
  }
  // ADMIN / SUPER_ADMIN: unscoped

  const requests = await db.medicineRequest.findMany({
    where,
    include: requestInclude,
    orderBy: { createdAt: 'desc' },
    // Pharmacy feed scans wider, then eligibility-filters to the latest 50.
    take: pharmacyId ? 200 : 50,
  })

  const now = new Date()
  const visibleRequests = pharmacyId
    ? requests.filter((request) => {
        const targeted = (request.broadcastTargets || []).some((t) => t.pharmacyId === pharmacyId)
        const responded = (request.responses || []).some((r) => r.pharmacyId === pharmacyId)
        return targeted || responded || pharmacyFeedEligibility(request, pharmacyProfile!, now).eligible
      }).slice(0, 50)
    : requests

  const items = visibleRequests.map((request) => {
    if (pharmacyId) {
      const myTarget = (request.broadcastTargets || []).find((t) => t.pharmacyId === pharmacyId)
      const myResponse = (request.responses || []).find((r) => r.pharmacyId === pharmacyId)
      const feed = pharmacyFeedEligibility(request, pharmacyProfile!, now)
      return {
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
      }
    }
    const { broadcastTargets, ...rest } = request
    return {
      ...rest,
      responses: shapeRankedResponses(request),
      broadcastTargets,
      broadcast: broadcastSummary(request),
    }
  })
  return ok({ items, total: items.length })
}

// POST /api/v1/medicine-requests
// Body (unchanged): { medicineName, medicineId?, quantity, prescriptionId?,
//   radiusKm?, lat?, lng?, pincode?, city?, notes?, expiresAt?, idempotencyKey? }
// Radius: min/default 50 km, patient may widen to 100/200/500/10000
// (Poora India); clamped server-side. Broadcasts to verified pharmacies
// inside the radius (max 50, India max 100; city/pincode fallback
// without geo — see src/lib/broadcast.ts), anonymized, 30-min SLA.
// A parchi-only request (prescriptionId, no medicineName) is stored as
// 'Parchi se dawai' so pharmacies read the name off the photo.
async function createMedRequestHandler(req: NextRequest) {
  const gate = await roleGate(req, ['PATIENT', 'ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.patientId) return forbidden('Patient authentication required')

  const parsedBody = await parseBody(req, createMedRequestHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const prescriptionId = body.prescriptionId || null
  const medicineName = (body.medicineName || '').toString().trim()
    || (prescriptionId ? 'Parchi se dawai' : '')
  const quantity = parseInt(body.quantity || '1')
  if (!medicineName) return badRequest('medicineName required')
  if (Number.isNaN(quantity) || quantity < 1) return badRequest('Invalid quantity')
  // The parchi photo becomes visible to feed pharmacies: only the
  // patient's OWN prescription may be attached, never someone else's.
  if (prescriptionId) {
    const rx = await db.prescription.findUnique({
      where: { id: prescriptionId },
      select: { id: true, patientId: true },
    })
    if (!rx || rx.patientId !== session.patientId) {
      return forbidden('Prescription does not belong to this patient')
    }
  }

  // ---------- IDEMPOTENCY ----------
  let idempotencyKey: string | undefined =
    (body.idempotencyKey || '').toString().trim() || undefined
  if (idempotencyKey) {
    const existing = await db.medicineRequest.findUnique({
      where: { idempotencyKey },
      include: requestInclude,
    })
    if (existing && existing.patientId !== session.patientId) return forbidden('Idempotency key belongs to another patient')
    if (existing) {
      const { broadcastTargets, ...rest } = existing
      return ok({
        request: { ...rest, responses: shapeRankedResponses(existing), broadcastTargets, broadcast: broadcastSummary(existing) },
        idempotentReplay: true,
      })
    }
  } else {
    idempotencyKey = randomUUID()
  }

  const now = new Date()
  const request = await db.medicineRequest.create({
    data: {
      idempotencyKey,
      patientId: session.patientId,
      familyMemberId: body.familyMemberId || null,
      medicineName,
      medicineId: body.medicineId || null,
      quantity,
      prescriptionId,
      status: 'OPEN',
      radiusKm: normalizeRadiusKm(body.radiusKm),
      latitude: body.lat ?? null,
      longitude: body.lng ?? null,
      pincode: body.pincode ?? null,
      city: body.city ?? null,
      notes: body.notes || null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + 24 * 60 * 60 * 1000),
      responseDueAt: responseDueAt(now),
    },
    include: { patient: { include: { user: { select: safeUserSelect } } } },
  })

  // Radius broadcast: nearest verified pharmacies only, anonymized payloads,
  // in-app notification + realtime + WhatsApp rail when configured.
  // Fail-safe: the request row already exists and the pharmacy parchi
  // feed admits by radius eligibility even without broadcast targets,
  // so a broadcast/notification failure must never 500 the patient
  // (live bug: Poora India requests created but returned 500).
  let broadcast: Awaited<ReturnType<typeof broadcastMedicineRequest>>
  try {
    broadcast = await broadcastMedicineRequest(db, request, { now })
  } catch (err) {
    console.error('[medicine-requests] broadcast failed', err)
    broadcast = {
      mode: 'NONE',
      targetCount: 0,
      targets: [],
      responseDueAt: responseDueAt(now),
      notificationsCreated: 0,
      messaging: { attempted: 0, sent: 0, failed: 0, configured: false },
    }
  }

  try { await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_REQUEST_CREATED',
      resourceType: 'MedicineRequest',
      resourceId: request.id,
      metadata: JSON.stringify({
        medicineName, quantity, idempotencyKey,
        broadcastMode: broadcast.mode,
        broadcastTargets: broadcast.targetCount,
        messaging: broadcast.messaging,
      }),
    },
  }) } catch (err) { console.error('[medicine-requests] audit failed', err) }

  void emitEvent({ event: 'request_created', aggregateType: 'medicine_request', aggregateId: request.id, actorId: session.userId, metadata: { status: request.status } })
  return ok({
    request,
    idempotencyKey,
    broadcast: {
      mode: broadcast.mode,
      targetCount: broadcast.targetCount,
      responseDueAt: broadcast.responseDueAt,
      slaMinutes: 30,
    },
  })
}

export const POST = withObservability({ name: 'medicine-requests.create' }, createMedRequestHandler)

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
