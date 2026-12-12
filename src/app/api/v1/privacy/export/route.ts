import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { badRequest, unauthorized, requireSession } from '@/lib/api'
import { rateLimit } from '@/lib/rate-limit'
import { withObservability } from '@/lib/with-observability'

export const runtime = 'nodejs'

// GET /api/v1/privacy/export — DPDP right of access: the patient downloads
// their own data as JSON. Auth + ownership only (no admin export of another
// patient here), per-user rate-limited, audit-logged. Secrets (password
// hash, OTP, tokens) are never included.
async function exportHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')
  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
  if (!patientId) return badRequest('Patient account required')

  if (!rateLimit(`dpdp-export:${session.userId}`, 3, 3600)) {
    return NextResponse.json(
      { success: false, error: { code: 'RATE_LIMITED', message: 'Export limit reached (3/hour). Try later.' } },
      { status: 429 },
    )
  }

  const [user, patient, orders, prescriptions, labOrders, appointments, consents, reviews, familyMembers, refills, medicineRequests] =
    await Promise.all([
      db.user.findUnique({
        where: { id: session.userId },
        select: { id: true, name: true, email: true, phone: true, role: true, preferredLanguage: true, isVerified: true, createdAt: true },
      }),
      db.patient.findUnique({ where: { id: patientId } }),
      db.order.findMany({ where: { patientId }, include: { items: true }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.prescription.findMany({ where: { patientId }, include: { items: true }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.labOrder.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.appointment.findMany({ where: { patientId }, orderBy: { scheduledAt: 'desc' }, take: 1000 }),
      db.consent.findMany({ where: { patientId }, orderBy: { grantedAt: 'desc' } }),
      db.review.findMany({ where: { userId: session.userId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
      db.familyMember.findMany({ where: { patientId } }),
      db.refillSchedule.findMany({ where: { patientId } }),
      db.medicineRequest.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 1000 }),
    ])

  const consentEvents = consents.length
    ? await db.consentEvent.findMany({ where: { consentId: { in: consents.map((c) => c.id) } }, orderBy: { createdAt: 'asc' } })
    : []

  await db.auditLog.create({
    data: {
      actorId: session.userId, actorRole: session.role, action: 'DPDP_DATA_EXPORT',
      resourceType: 'Patient', resourceId: patientId,
      metadata: JSON.stringify({
        orders: orders.length, prescriptions: prescriptions.length,
        labOrders: labOrders.length, consents: consents.length,
      }),
      ipAddress: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null,
    },
  })

  const payload = {
    exportedAt: new Date().toISOString(),
    format: 'swasth-dpdp-export-v1',
    profile: user, patient, orders, prescriptions, labOrders, appointments,
    consents, consentEvents, reviews, familyMembers, refills, medicineRequests,
    note: 'Money amounts are in paise. Records retained under law (orders/invoices/audit) are included here and are not deleted on erasure; see docs/DPDP.md.',
  }
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="swasth-my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  })
}

export const GET = withObservability({ name: 'privacy.export' }, exportHandler)
