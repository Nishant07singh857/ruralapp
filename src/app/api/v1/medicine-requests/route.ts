import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { withObservability } from '@/lib/with-observability'
import { randomUUID } from 'crypto'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

// GET /api/v1/medicine-requests
// Patient sees own; pharmacy sees those within radius/where they responded; admin sees all.
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN', 'DOCTOR'])
  if (!session) return badRequest('Authentication required')

  let where: any = {}
  if (session.role === ROLES.PATIENT && session.patientId) where.patientId = session.patientId
  if (session.role === ROLES.PHARMACY_ADMIN || session.role === ROLES.PHARMACIST) {
    // show requests this pharmacy has responded to OR open ones (within radius for MVP: all open)
    where.OR = [{ status: 'OPEN' }, { responses: { some: { pharmacyId: session.pharmacyId } } }]
  }

  const requests = await db.medicineRequest.findMany({
    where,
    include: {
      patient: { include: { user: true } },
      responses: { include: { pharmacy: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  return ok({ items: requests, total: requests.length })
}

// POST /api/v1/medicine-requests
// Body: { medicineName, medicineId?, quantity, prescriptionId?, radiusKm?, lat?, lng?, pincode?, city?, notes?, expiresAt?, idempotencyKey? }
// If idempotencyKey matches an existing MedicineRequest, that request is returned (no duplicate broadcast).
async function createMedRequestHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'ADMIN'])
  if (!session || !session.patientId) return badRequest('Patient authentication required')

  const body = await req.json().catch(() => ({} as any))
  const medicineName = (body.medicineName || '').toString().trim()
  const quantity = parseInt(body.quantity || '1')
  if (!medicineName) return badRequest('medicineName required')
  if (Number.isNaN(quantity) || quantity < 1) return badRequest('Invalid quantity')

  // ---------- IDEMPOTENCY ----------
  let idempotencyKey: string | undefined =
    (body.idempotencyKey || '').toString().trim() || undefined
  if (idempotencyKey) {
    const existing = await db.medicineRequest.findUnique({
      where: { idempotencyKey },
      include: { patient: { include: { user: true } }, responses: { include: { pharmacy: true } } },
    })
    if (existing) return ok({ request: existing, idempotentReplay: true })
  } else {
    idempotencyKey = randomUUID()
  }

  const request = await db.medicineRequest.create({
    data: {
      idempotencyKey,
      patientId: session.patientId,
      familyMemberId: body.familyMemberId || null,
      medicineName,
      medicineId: body.medicineId || null,
      quantity,
      prescriptionId: body.prescriptionId || null,
      status: 'OPEN',
      radiusKm: Math.min(body.radiusKm ?? 10, 50),
      latitude: body.lat ?? null,
      longitude: body.lng ?? null,
      pincode: body.pincode ?? null,
      city: body.city ?? null,
      notes: body.notes || null,
      expiresAt: body.expiresAt ? new Date(body.expiresAt) : new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
    include: { patient: { include: { user: true } } },
  })

  // Broadcast to all pharmacies (realtime) and create notification
  const pharmacies = await db.pharmacy.findMany({ where: { verificationStatus: 'APPROVED' }, select: { userId: true, name: true } })

  const notificationsData = pharmacies
    .filter(p => p.userId)
    .map(p => ({
      userId: p.userId as string,
      type: 'MEDICINE_REQUEST_CREATED',
      title: 'New Medicine Request',
      message: `${medicineName} - ${quantity} - Patient: ${session.name}`,
      data: JSON.stringify({ requestId: request.id, medicineName, quantity }),
    }))

  if (notificationsData.length > 0) {
    await db.notification.createMany({ data: notificationsData })
  }

  await relay({ channel: channels.role('PHARMACY_ADMIN'), event: events.REQUEST_NEW, payload: { request } })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'MEDICINE_REQUEST_CREATED',
      resourceType: 'MedicineRequest',
      resourceId: request.id,
      metadata: JSON.stringify({ medicineName, quantity, idempotencyKey }),
    },
  })

  return ok({ request, idempotencyKey })
}

export const POST = withObservability({ name: 'medicine-requests.create' }, createMedRequestHandler)

