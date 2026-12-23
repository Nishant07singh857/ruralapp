import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { db } from '@/lib/db'
import { ok } from '@/lib/api'
import { parseBody, emptyBodySchema } from '@/lib/validation'
import {
  generateSettlement,
  previousCompletedCycle,
  SettlementError,
} from '@/lib/settlement'
import {
  generatePartnerSettlement,
  PartnerSettlementError,
  type PartnerType,
} from '@/lib/partner-settlement'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

export const runtime = 'nodejs'

// POST /api/v1/system/settlement-generation — cron-only weekly DRAFT
// settlement generation (audit C-H06: generation was manual-only).
// Requires header `x-cron-secret` matching env CRON_SECRET; fails
// closed when unset (same contract as /system/payout-sync).
//
// Safety: this only creates DRAFT settlements for the previous
// completed Mon–Sun IST cycle, exactly like the admin generate action.
// Approval and payout stay admin+MFA actions — cron never moves money.
// generateSettlement is idempotent per (pharmacy, cycle), so a repeated
// or overlapping tick returns the existing rows instead of duplicating.
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(expected).digest()
  return crypto.timingSafeEqual(a, b)
}

async function GETHandler() {
  return NextResponse.json({ error: 'Method Not Allowed' }, { status: 405, headers: { Allow: 'POST' } })
}

async function POSTHandler(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    log.error({ msg: '[settlement-generation] CRON_SECRET is not configured; refusing to run' })
    return NextResponse.json({ error: 'Cron not configured' }, { status: 503 })
  }
  if (!secretMatches(req.headers.get('x-cron-secret'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const parsedBody = await parseBody(req, emptyBodySchema)
  if (!parsedBody.ok) return parsedBody.response

  const cycle = previousCompletedCycle()
  const pharmacies = await db.pharmacy.findMany({
    where: { verificationStatus: 'APPROVED' },
    select: { id: true },
  })

  let created = 0
  let existing = 0
  const errors: Array<{ pharmacyId: string; code: string }> = []
  for (const { id: pharmacyId } of pharmacies) {
    try {
      const result = await generateSettlement({ pharmacyId, cycle })
      if (result.created) created += 1
      else existing += 1
    } catch (err) {
      if (err instanceof SettlementError) {
        errors.push({ pharmacyId, code: err.code })
      } else {
        throw err
      }
    }
  }

  // Doctor/lab partner settlements (P1): same DRAFT-only contract.
  const partnerTargets: Array<{ partnerType: PartnerType; partnerId: string }> = [
    ...(
      await db.doctor.findMany({
        where: { verificationStatus: 'APPROVED' },
        select: { id: true },
      })
    ).map((d) => ({ partnerType: 'DOCTOR' as PartnerType, partnerId: d.id })),
    ...(
      await db.lab.findMany({
        where: { verificationStatus: 'APPROVED' },
        select: { id: true },
      })
    ).map((l) => ({ partnerType: 'LAB' as PartnerType, partnerId: l.id })),
  ]
  let partnerCreated = 0
  let partnerExisting = 0
  const partnerErrors: Array<{ partnerType: string; partnerId: string; code: string }> = []
  for (const target of partnerTargets) {
    try {
      const result = await generatePartnerSettlement({ ...target, cycle })
      if (result.created) partnerCreated += 1
      else partnerExisting += 1
    } catch (err) {
      if (err instanceof PartnerSettlementError) {
        partnerErrors.push({ ...target, code: err.code })
      } else {
        throw err
      }
    }
  }

  return ok({
    cycleKey: cycle.cycleKey,
    periodStart: cycle.periodStart,
    periodEnd: cycle.periodEnd,
    pharmacies: pharmacies.length,
    created,
    existing,
    errors,
    partners: partnerTargets.length,
    partnerCreated,
    partnerExisting,
    partnerErrors,
  })
}

export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
