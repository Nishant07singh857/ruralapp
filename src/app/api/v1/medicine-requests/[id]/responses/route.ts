import { emitEvent } from '@/lib/analytics'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, notFound, badRequest, forbidden, roleGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { rankResponses, quoteBlockReason, validateQuoteInput, pharmacyFeedEligibility } from '@/lib/broadcast'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, intSchema, longTextSchema, numericSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const postBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  quantity: intSchema.nullable().optional(),
  price: numericSchema.nullable().optional(),
  pickupTime: z.union([z.string().max(64), z.number()]).nullable().optional(),
  deliveryTime: z.union([z.string().max(64), z.number()]).nullable().optional(),
  notes: longTextSchema.nullable().optional(),
  expiresAt: z.union([z.string().max(64), z.number()]).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/medicine-requests/[id]/responses
// Pharmacy responds with price to a parchi-feed request: broadcast-
// targeted, feed-eligible (inside the request radius —
// pharmacyFeedEligibility), or a legacy request with no broadcast
// targets. Anyone else gets 403.
// Body (unchanged): { status, quantity?, price?, pickupTime?, deliveryTime?,
//   notes?, expiresAt? } — price is integer paise. Responses after the 30-min SLA are
// accepted but flagged late and ranked down on response time. Patient
// identity is never returned here (anonymized until selection).
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const parsedParams = parseParams(await params, postParamsSchema)
    if (!parsedParams.ok) return parsedParams.response
    const { id } = parsedParams.data
    const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
    if (!gate.session) return gate.response
    const session = gate.session
    if (!session.pharmacyId) return forbidden('Pharmacy authentication required')

    const parsedBody = await parseBody(req, postBodySchema)
    if (!parsedBody.ok) return parsedBody.response
    const body = parsedBody.data as any
    // HIGH-16: fail-closed quote validation — positive integer qty/price
    // required for available quotes; negative/zero/fractional rejected.
    const validated = validateQuoteInput(body)
    if (!validated.ok) return badRequest(validated.message, validated.code)
    const { status } = validated.quote

    const request = await db.medicineRequest.findUnique({
      where: { id },
      include: {
        patient: { select: { userId: true } },
        broadcastTargets: { select: { id: true, pharmacyId: true, distanceKm: true, status: true } },
        responses: {
          select: { id: true, status: true, price: true, distanceKm: true, createdAt: true, pharmacy: { select: { rating: true } } },
        },
      },
    })
    if (!request) return notFound('Medicine request not found')
    // HIGH-16: quoting only after patient OTP consent (OPEN/RESPONDED).
    // PENDING_CONSENT and every other/unknown status fail closed.
    const quoteBlock = quoteBlockReason(request)
    if (!quoteBlock.ok) return badRequest(quoteBlock.message, quoteBlock.code)

    const myTarget = (request.broadcastTargets || []).find((t: any) => t.pharmacyId === session.pharmacyId)
    let feedDistanceKm: number | null = null
    let feedVia: string | null = null
    if (!myTarget && (request.broadcastTargets || []).length > 0) {
      const pharmacyProfile = await db.pharmacy.findUnique({
        where: { id: session.pharmacyId },
        select: { id: true, latitude: true, longitude: true, pincode: true, city: true, verificationStatus: true },
      })
      const feed = pharmacyProfile ? pharmacyFeedEligibility(request, pharmacyProfile) : null
      if (!feed?.eligible) {
        return forbidden('This request is outside your parchi feed radius')
      }
      feedDistanceKm = feed.distanceKm
      feedVia = feed.via
    }

    // Prevent duplicate responses by same pharmacy
    const existing = await db.pharmacyResponse.findFirst({ where: { requestId: id, pharmacyId: session.pharmacyId } })
    if (existing) return badRequest('You have already responded to this request')

    const now = new Date()
    const lateResponse = !!request.responseDueAt && now.getTime() > new Date(request.responseDueAt).getTime()

    const response = await db.pharmacyResponse.create({
      data: {
        requestId: id,
        pharmacyId: session.pharmacyId,
        status,
        quantity: validated.quote.quantity,
        // price is paise (BigInt column), validated positive integer.
        price: validated.quote.pricePaise,
        pickupTime: body.pickupTime || null,
        deliveryTime: body.deliveryTime || null,
        notes: body.notes || null,
        expiresAt: validated.quote.expiresAt,
        distanceKm: myTarget?.distanceKm ?? feedDistanceKm,
      },
      include: { pharmacy: { select: { id: true, name: true, city: true, rating: true } } },
    })

    // Rank snapshot against peers known now (list/detail recompute live).
    const ranked = rankResponses(
      [
        ...(request.responses || []).map((r: any) => ({
          id: r.id, status: r.status, price: r.price, distanceKm: r.distanceKm,
          rating: r.pharmacy?.rating ?? null, createdAt: r.createdAt,
        })),
        {
          id: response.id, status: response.status, price: response.price,
          distanceKm: response.distanceKm, rating: response.pharmacy?.rating ?? null,
          createdAt: response.createdAt,
        },
      ],
      { requestCreatedAt: request.createdAt },
    )
    const mine = ranked.find((r) => r.response.id === response.id)
    if (mine?.rankScore != null) {
      await db.pharmacyResponse.update({ where: { id: response.id }, data: { rankScore: mine.rankScore } })
      response.rankScore = mine.rankScore
    }

    if (myTarget) {
      await db.medicineRequestBroadcastTarget.update({
        where: { id: myTarget.id },
        data: { status: 'RESPONDED', respondedAt: now },
      })
    } else if (feedVia) {
      // Feed responder joins the target list as RESPONDED so summaries,
      // ranking distance and selection reveal treat it like a target.
      await db.medicineRequestBroadcastTarget.createMany({
        data: [{
          requestId: id,
          pharmacyId: session.pharmacyId,
          distanceKm: feedDistanceKm,
          matchType: feedVia,
          status: 'RESPONDED',
          notifiedAt: now,
          respondedAt: now,
          expiresAt: request.responseDueAt ?? now,
        }],
        skipDuplicates: true,
      })
    }

    // Update request status if first response
    if (request.status === 'OPEN') {
      await db.medicineRequest.update({ where: { id }, data: { status: 'RESPONDED' } })
    }

    // Notify patient (pharmacy identity is fine to show the patient).
    if (request.patient?.userId) {
      await db.notification.create({
        data: {
          userId: request.patient.userId,
          type: 'PHARMACY_RESPONDED',
          title: 'Pharmacy Responded',
          message: `${response.pharmacy.name} responded to your "${request.medicineName}" request.`,
          data: JSON.stringify({ requestId: id, responseId: response.id }),
        },
      })
      await relay({
        channel: channels.user(request.patient.userId),
        event: events.NOTIFICATION,
        payload: { type: 'PHARMACY_RESPONDED', title: 'Pharmacy Responded', message: `${response.pharmacy.name} responded to your request.`, requestId: id },
      })
      await relay({ channel: channels.request(id), event: events.REQUEST_RESPONSE, payload: { responseId: response.id, requestId: id } })
    }

    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'PHARMACY_RESPONDED',
        resourceType: 'MedicineRequest',
        resourceId: id,
        metadata: JSON.stringify({ pharmacyId: session.pharmacyId, status, lateResponse, rank: mine?.rank ?? null }),
      },
    })

    void emitEvent({ event: 'response_received', aggregateType: 'medicine_request', aggregateId: id, actorId: session.userId, metadata: { status } })
    return ok({ response, rank: mine?.rank ?? null, rankScore: mine?.rankScore ?? null, lateResponse })
  } catch (error) {
    log.error({ msg: 'medicine-requests/[id]/responses error', err: error })
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)

// PATCH /api/v1/medicine-requests/[id]/responses — pharmacy corrects its
// OWN quote (wrong price etc.) while the request is still open and its
// response has not been selected by the patient.
async function PATCHHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const gate = await roleGate(req, ['PHARMACY_ADMIN', 'PHARMACIST'])
  if (!gate.session) return gate.response
  const session = gate.session
  if (!session.pharmacyId) return forbidden('Pharmacy authentication required')
  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const validated = validateQuoteInput(body)
  if (!validated.ok) return badRequest(validated.message, validated.code)

  const request = await db.medicineRequest.findUnique({ where: { id }, select: { id: true, status: true } })
  if (!request) return notFound('Medicine request not found')
  if (!['OPEN', 'RESPONDED'].includes(request.status)) {
    return badRequest('This request is closed; the response can no longer be changed', 'REQUEST_CLOSED')
  }
  const existing = await db.pharmacyResponse.findFirst({ where: { requestId: id, pharmacyId: session.pharmacyId } })
  if (!existing) return notFound('You have not responded to this request')
  if (existing.selected) {
    return badRequest('The patient has already selected your response; it can no longer be changed', 'RESPONSE_SELECTED')
  }
  const response = await db.pharmacyResponse.update({
    where: { id: existing.id },
    data: {
      status: validated.quote.status,
      quantity: validated.quote.quantity,
      price: validated.quote.pricePaise,
      pickupTime: body.pickupTime || null,
      deliveryTime: body.deliveryTime || null,
      notes: body.notes || null,
      expiresAt: validated.quote.expiresAt,
    },
    include: { pharmacy: { select: { id: true, name: true, city: true, rating: true } } },
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role,
      action: 'PHARMACY_RESPONSE_UPDATED', resourceType: 'MedicineRequest', resourceId: id,
      metadata: JSON.stringify({ pharmacyId: session.pharmacyId, status: validated.quote.status }),
    },
  }).catch(() => {})
  return ok({ response })
}

export const PATCH = withApiErrorEnvelope(PATCHHandler)
