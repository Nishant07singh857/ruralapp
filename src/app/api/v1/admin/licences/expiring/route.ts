import { NextRequest } from 'next/server'
import { timingSafeEqual } from 'crypto'
import { db } from '@/lib/db'
import { ok, fail } from '@/lib/api'
import { licenceExpiryState, LICENCE_EXPIRY_WARNING_DAYS } from '@/lib/licence'
import { expireStaleReservations } from '@/lib/stock'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// POST /api/v1/admin/licences/expiring
// Cron-secret protected (header x-cron-secret = CRON_SECRET; fails closed
// when unset). Lists APPROVED pharmacies/doctors/labs/pharmacy licences
// whose licence is expired, expiring within 30 days, or missing an expiry
// date, and notifies owners (at most one reminder per entity per day).
// Also sweeps expired stock reservations as housekeeping.
function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const provided = req.headers.get('x-cron-secret') || ''
  const a = Buffer.from(provided)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

async function notifyOnce(userId: string | null, entityType: string, entityId: string, name: string, state: string, expiry: Date | null) {
  if (!userId) return false
  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const existing = await db.notification.findFirst({
    where: {
      userId,
      type: 'LICENCE_EXPIRY',
      createdAt: { gte: startOfDay },
      data: { contains: entityId },
    },
    select: { id: true },
  })
  if (existing) return false
  const message =
    state === 'EXPIRED'
      ? `Licence for ${name} has expired. Trading is blocked until it is renewed and re-verified.`
      : state === 'MISSING'
        ? `Licence expiry date for ${name} is missing. Please update it for verification.`
        : `Licence for ${name} expires on ${expiry?.toLocaleDateString('en-IN')}. Please renew it before expiry.`
  await db.notification.create({
    data: {
      userId,
      type: 'LICENCE_EXPIRY',
      title: 'Licence Expiry Reminder',
      message,
      data: JSON.stringify({ entityType, entityId, state, expiry }),
    },
  })
  return true
}

async function POSTHandler(req: NextRequest) {
  if (!cronAuthorized(req)) {
    return fail({ code: 'UNAUTHORIZED', message: 'Invalid or missing cron secret' }, 401)
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const now = new Date()
  const horizon = new Date(now.getTime() + LICENCE_EXPIRY_WARNING_DAYS * 24 * 60 * 60 * 1000)
  const expiryFilter = {
    verificationStatus: 'APPROVED',
    OR: [{ licenceExpiryDate: null }, { licenceExpiryDate: { lte: horizon } }],
  }

  const [pharmacies, doctors, labs, pharmacyLicences] = await Promise.all([
    db.pharmacy.findMany({
      where: expiryFilter,
      select: { id: true, name: true, userId: true, licenceExpiryDate: true, verificationStatus: true },
    }),
    db.doctor.findMany({
      where: expiryFilter,
      select: { id: true, userId: true, licenceExpiryDate: true, verificationStatus: true, user: { select: { name: true } } },
    }),
    db.lab.findMany({
      where: expiryFilter,
      select: { id: true, name: true, userId: true, licenceExpiryDate: true, verificationStatus: true },
    }),
    db.pharmacyLicense.findMany({
      where: {
        verificationStatus: 'APPROVED',
        OR: [{ validUntil: null }, { validUntil: { lte: horizon } }],
      },
      select: {
        id: true, licenseNumber: true, validUntil: true, verificationStatus: true,
        pharmacy: { select: { name: true, userId: true } },
      },
    }),
  ])

  const items: any[] = []
  let notificationsCreated = 0
  const collect = async (entityType: string, rows: any[], nameOf: (r: any) => string, userOf: (r: any) => string | null) => {
    for (const row of rows) {
      const state = licenceExpiryState(row, now)
      const expiry = row.licenceExpiryDate ?? row.validUntil ?? null
      items.push({ entityType, id: row.id, name: nameOf(row), state, expiry })
      if (await notifyOnce(userOf(row), entityType, row.id, nameOf(row), state, expiry)) {
        notificationsCreated += 1
      }
    }
  }
  await collect('Pharmacy', pharmacies, (r) => r.name, (r) => r.userId)
  await collect('Doctor', doctors, (r) => r.user?.name || 'Doctor', (r) => r.userId)
  await collect('Lab', labs, (r) => r.name, (r) => r.userId)
  await collect(
    'PharmacyLicense',
    pharmacyLicences,
    (r) => `${r.pharmacy?.name || 'Pharmacy'} licence ${r.licenseNumber}`,
    (r) => r.pharmacy?.userId || null,
  )

  const releasedReservations = await expireStaleReservations(db, now)

  await db.auditLog.create({
    data: {
      action: 'LICENCE_EXPIRY_SWEEP',
      resourceType: 'System',
      metadata: JSON.stringify({
        flagged: items.length,
        notificationsCreated,
        releasedReservations,
      }),
    },
  })

  return ok({ items, total: items.length, notificationsCreated, releasedReservations })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
