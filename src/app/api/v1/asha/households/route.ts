// GET  /api/v1/asha/households?q= — apne hi parivaar, member summary ke saath
// POST /api/v1/asha/households    — naya parivaar + sadasya (consent zaroori)
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { auditAsha, householdInclude, requireAshaWorker, shapeHousehold, signKeySchema } from '../_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const memberSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(['MOTHER', 'CHILD', 'ADULT']),
  edd: z.string().datetime().optional(),
  dob: z.string().datetime().optional(),
  pregnancyWeek: z.number().int().min(0).max(45).optional(),
  birthWeightKg: z.number().gt(0).lt(10).optional(),
  highRisk: z.array(signKeySchema).max(20).optional(),
})

const createSchema = z.object({
  headName: z.string().trim().min(1).max(120),
  landmark: z.string().trim().max(200).optional(),
  village: z.string().trim().max(120).optional(),
  phone: z.string().trim().min(10).max(15).optional(),
  consentGiven: z.boolean(),
  members: z.array(memberSchema).max(30).default([]),
})

async function GETHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const q = new URL(req.url).searchParams.get('q')?.trim()

  const households = await db.ashaHousehold.findMany({
    where: {
      ashaId: gate.worker.id,
      ...(q
        ? {
            OR: [
              { headName: { contains: q, mode: 'insensitive' as const } },
              { landmark: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q } },
              { members: { some: { name: { contains: q, mode: 'insensitive' as const } } } },
            ],
          }
        : {}),
    },
    include: householdInclude,
    orderBy: { createdAt: 'asc' },
    take: 500,
  })

  const items = households.map(shapeHousehold)
  return ok({ items, households: items })
}

async function POSTHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const parsed = await parseBody(req, createSchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  // DPDP (plan §5): parivaar ki marzi bina record nahi banta.
  if (body.consentGiven !== true) {
    return fail(
      { code: 'CONSENT_REQUIRED', message: 'Parivaar ki marzi (consent) zaroori hai — pehle samjha kar haan lein.' },
      400,
    )
  }

  const household = await db.ashaHousehold.create({
    data: {
      ashaId: gate.worker.id,
      headName: body.headName,
      landmark: body.landmark ?? null,
      village: body.village ?? gate.worker.village,
      phone: body.phone ?? null,
      consentGiven: true,
      consentAt: new Date(),
      members: {
        create: body.members.map((m) => ({
          name: m.name,
          kind: m.kind,
          edd: m.edd ? new Date(m.edd) : null,
          dob: m.dob ? new Date(m.dob) : null,
          pregnancyWeek: m.pregnancyWeek ?? null,
          birthWeightKg: m.birthWeightKg ?? null,
          highRisk: m.highRisk ?? undefined,
        })),
      },
    },
    include: householdInclude,
  })

  await auditAsha(gate.session, 'ASHA_HOUSEHOLD_CREATED', 'AshaHousehold', household.id, {
    members: body.members.length,
  })

  const shaped = shapeHousehold(household)
  return ok({ ...shaped, household: shaped }, 201)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
