import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { requireFeature } from '@/lib/plans'
import {
  CARE_ITEM_TYPES,
  checkCarePlanAccess,
  computeItemNextDue,
  shapeCarePlan,
} from '@/lib/care-plan'
import { z } from 'zod'
import { parseBody, parseQuery, idSchema } from '@/lib/validation'

// Care plans (PATIENT_CARE feature). NOTE: CarePlan/CarePlanItem models
// land with the 90-day schema migration (B-care.md); `(db as any)` keeps
// this compiling against the pre-migration client — remove casts after
// `prisma generate` with the new models.
const careDb = db as any

const itemSchema = z.object({
  type: z.enum(CARE_ITEM_TYPES),
  title: z.string().trim().min(1).max(200),
  medicineName: z.string().trim().max(200).nullable().optional(),
  labTestName: z.string().trim().max(200).nullable().optional(),
  doctorName: z.string().trim().max(200).nullable().optional(),
  intervalDays: z.number().int().min(1).max(365),
  startAt: z.string().max(64).optional(), // ISO; default now
  endAt: z.string().max(64).nullable().optional(),
  reminderLeadDays: z.number().int().min(0).max(30).optional(),
  notes: z.string().max(2000).nullable().optional(),
})

const postBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  conditions: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  notes: z.string().max(2000).nullable().optional(),
  reviewAt: z.string().max(64).nullable().optional(),
  items: z.array(itemSchema).max(50).default([]),
})

const getQuerySchema = z.object({
  patientId: z.union([z.literal(''), idSchema]).optional(),
})

export const runtime = 'nodejs'

const planInclude = {
  items: {
    where: { status: { in: ['ACTIVE', 'PAUSED'] } },
    include: {
      completions: { orderBy: { dueAt: 'desc' }, take: 200 },
    },
  },
}

function parseDate(value: string | null | undefined): Date | null | 'invalid' {
  if (value == null || value === '') return null
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d : 'invalid'
}

// GET /api/v1/care-plans — own plans. ?patientId= reads another patient's
// plans ONLY with recorded FAMILY_MEMBER consent (caregiver, read-only);
// the PATIENT_CARE gate is checked against the plan owner's account.
async function getHandler(req: NextRequest) {
  const parsedQuery = parseQuery(req, getQuerySchema)
  if (!parsedQuery.ok) return parsedQuery.response
  const authGate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN', 'SUPER_ADMIN'])
  if (!authGate.session) return authGate.response
  const session = authGate.session

  const ownPatient = await db.patient.findUnique({
    where: { userId: session.userId },
    select: { id: true, userId: true },
  })
  const requestedPatientId = parsedQuery.data.patientId || ownPatient?.id
  if (!requestedPatientId) return forbidden('Patient profile not found')

  const patient = requestedPatientId === ownPatient?.id
    ? ownPatient
    : await db.patient.findUnique({
        where: { id: requestedPatientId },
        select: { id: true, userId: true },
      })
  if (!patient) return notFound('Patient not found')

  const access = await checkCarePlanAccess(db, {
    patientId: patient.id,
    patientUserId: patient.userId,
    requesterUserId: session.userId,
  })
  if (!access.allowed && session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN') {
    return forbidden('Caregiver access needs the patient\u2019s recorded consent')
  }

  const gate = await requireFeature(patient.userId, 'patient.care_plan', { role: session.role })
  if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })

  const plans = await careDb.carePlan.findMany({
    where: { patientId: patient.id, status: { in: ['ACTIVE', 'PAUSED'] } },
    include: planInclude,
    orderBy: { createdAt: 'desc' },
    take: 20,
  })
  const now = new Date()
  return ok({
    items: plans.map((p: any) => shapeCarePlan(p, now)),
    access: access.via,
    plan: gate.plan,
  })
}

// POST /api/v1/care-plans — create own care plan (owner only, gated).
// Body: { title, conditions[], notes?, reviewAt?, items[{type,title,
// intervalDays,startAt?,medicineName?|labTestName?|doctorName?}] }
async function postHandler(req: NextRequest) {
  const authGate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN'])
  if (!authGate.session) return authGate.response
  const session = authGate.session
  const patient = await db.patient.findUnique({
    where: { userId: session.userId },
    select: { id: true },
  })
  if (!patient) return forbidden('Patient profile not found')

  const gate = await requireFeature(session.userId, 'patient.care_plan', { role: session.role })
  if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const reviewAt = parseDate(body.reviewAt)
  if (reviewAt === 'invalid') return badRequest('reviewAt must be an ISO date')

  const now = new Date()
  const items: any[] = []
  for (const item of body.items) {
    const startAt = parseDate(item.startAt) ?? now
    const endAt = parseDate(item.endAt)
    if (startAt === 'invalid' || endAt === 'invalid') {
      return badRequest('item startAt/endAt must be ISO dates')
    }
    const nextDueAt = computeItemNextDue({ ...item, startAt, endAt, status: 'ACTIVE' })
    items.push({
      type: item.type,
      title: item.title,
      medicineName: item.medicineName ?? null,
      labTestName: item.labTestName ?? null,
      doctorName: item.doctorName ?? null,
      intervalDays: item.intervalDays,
      startAt,
      endAt,
      nextDueAt,
      reminderLeadDays: item.reminderLeadDays ?? 3,
      notes: item.notes ?? null,
      status: 'ACTIVE',
    })
  }

  const plan = await careDb.carePlan.create({
    data: {
      patientId: patient.id,
      title: body.title,
      conditions: JSON.stringify(body.conditions),
      notes: body.notes ?? null,
      reviewAt,
      status: 'ACTIVE',
      createdByUserId: session.userId,
      items: { create: items },
    },
    include: planInclude,
  })
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'CARE_PLAN_CREATED',
      resourceType: 'CarePlan',
      resourceId: plan.id,
      metadata: JSON.stringify({ conditions: body.conditions, itemCount: items.length }),
    },
  }).catch(() => {})
  return ok({ carePlan: shapeCarePlan(plan, now) }, 201)
}

export const GET = withObservability({ name: 'care-plans.list' }, getHandler)
export const POST = withObservability({ name: 'care-plans.create' }, postHandler)
