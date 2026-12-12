import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, fail, requireRole } from '@/lib/api'
import { z } from 'zod'
import { parseQuery } from '@/lib/validation'
import { getInsuranceConfig, PREAUTH_STATUSES, CLAIM_STATUSES } from '@/lib/insurance'
import { isSchemaPendingError } from '@/lib/delivery-ops'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const dbx = db as any

const querySchema = z.object({
  type: z.enum(['preauth', 'claim', 'all']).default('all'),
  status: z.string().trim().max(32).optional(),
})

// GET /api/v1/insurance/admin/queue — cashless-desk work queue:
// pre-auths + claims needing attention (SUBMITTED/QUERIED/UNDER_REVIEW
// by default), oldest first. Admin only.
export async function GET(req: NextRequest) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!session) return badRequest('Admin authentication required')

  const parsed = parseQuery(req, querySchema)
  if (!parsed.ok) return parsed.response
  const { type, status } = parsed.data

  const preAuthStatuses = status
    ? (PREAUTH_STATUSES as readonly string[]).includes(status) ? [status] : []
    : ['SUBMITTED', 'QUERIED']
  const claimStatuses = status
    ? (CLAIM_STATUSES as readonly string[]).includes(status) ? [status] : []
    : ['SUBMITTED', 'UNDER_REVIEW', 'QUERIED']

  try {
    const [preAuths, claims] = await Promise.all([
      type === 'claim' || preAuthStatuses.length === 0
        ? Promise.resolve([])
        : dbx.insurancePreAuth.findMany({
            where: { status: { in: preAuthStatuses } },
            include: { policy: { select: { insurerName: true, insurerCode: true } } },
            orderBy: { createdAt: 'asc' },
            take: 100,
          }),
      type === 'preauth' || claimStatuses.length === 0
        ? Promise.resolve([])
        : dbx.insuranceClaim.findMany({
            where: { status: { in: claimStatuses } },
            include: { policy: { select: { insurerName: true, insurerCode: true } } },
            orderBy: { createdAt: 'asc' },
            take: 100,
          }),
    ])

    return ok({
      providerConfigured: getInsuranceConfig().configured,
      preAuths: preAuths.map((p: any) => ({
        id: p.id, patientId: p.patientId, status: p.status,
        serviceType: p.serviceType,
        insurerName: p.policy?.insurerName ?? null,
        estimatedAmountPaise: Number(p.estimatedAmountPaise),
        insurerRef: p.insurerRef ?? null,
        submittedAt: p.submittedAt ?? null, createdAt: p.createdAt,
      })),
      claims: claims.map((c: any) => ({
        id: c.id, patientId: c.patientId, status: c.status,
        claimType: c.claimType, serviceType: c.serviceType,
        insurerName: c.policy?.insurerName ?? null,
        claimedAmountPaise: Number(c.claimedAmountPaise),
        insurerClaimRef: c.insurerClaimRef ?? null,
        submittedAt: c.submittedAt ?? null, createdAt: c.createdAt,
      })),
    })
  } catch (err) {
    if (isSchemaPendingError(err)) {
      return fail({ code: 'SCHEMA_PENDING', message: 'Insurance is not available yet (database update pending)' }, 503)
    }
    throw err
  }
}
