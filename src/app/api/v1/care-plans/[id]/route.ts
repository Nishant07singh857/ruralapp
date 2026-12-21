import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, forbidden, notFound, roleGate } from '@/lib/api'
import { withObservability } from '@/lib/with-observability'
import { requireFeature } from '@/lib/plans'
import {
  CARE_ITEM_TYPES,
  CARE_PLAN_STATUSES,
  COMPLETION_STATUSES,
  checkCarePlanAccess,
  computeItemNextDue,
  shapeCarePlan,
} from '@/lib/care-plan'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'

// Single care plan: GET (owner or consented caregiver), PATCH (owner only:
// plan fields, add item, item status, record completion -> adherence).
// `(db as any)` until the 90-day schema migration lands (B-care.md).
const careDb = db as any

const paramsSchema = z.object({ id: idSchema })

const patchBodySchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  conditions: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  notes: z.string().max(2000).nullable().optional(),
  reviewAt: z.string().max(64).nullable().optional(),
  status: z.enum(CARE_PLAN_STATUSES).optional(),
  addItem: z.object({
    type: z.enum(CARE_ITEM_TYPES),
    title: z.string().trim().min(1).max(200),
    medicineName: z.string().trim().max(200).nullable().optional(),
    labTestName: z.string().trim().max(200).nullable().optional(),
    doctorName: z.string().trim().max(200).nullable().optional(),
    intervalDays: z.number().int().min(1).max(365),
    startAt: z.string().max(64).optional(),
    endAt: z.string().max(64).nullable().optional(),
    reminderLeadDays: z.number().int().min(0).max(30).optional(),
    notes: z.string().max(2000).nullable().optional(),
  }).optional(),
  itemUpdate: z.object({
    itemId: idSchema,
    status: z.enum(['ACTIVE', 'PAUSED', 'COMPLETED']).optional(),
    intervalDays: z.number().int().min(1).max(365).optional(),
  }).optional(),
  completion: z.object({
    itemId: idSchema,
    status: z.enum(COMPLETION_STATUSES),
    dueAt: z.string().max(64).optional(), // default: item's current next due
    note: z.string().max(500).nullable().optional(),
  }).optional(),
})

export const runtime = 'nodejs'

const planInclude = {
  items: {
    where: { status: { in: ['ACTIVE', 'PAUSED'] } },
    include: { completions: { orderBy: { dueAt: 'desc' }, take: 200 } },
  },
  patient: { select: { id: true, userId: true } },
}

async function loadPlan(id: string) {
  return careDb.carePlan.findUnique({ where: { id }, include: planInclude })
}

function parseDate(value: string | null | undefined): Date | null | 'invalid' {
  if (value == null || value === '') return null
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? d : 'invalid'
}

async function getHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const authGate = await roleGate(req, ['PATIENT', 'FAMILY_MEMBER', 'ADMIN', 'SUPER_ADMIN'])
  if (!authGate.session) return authGate.response
  const session = authGate.session

  const plan = await loadPlan(parsedParams.data.id)
  if (!plan) return notFound('Care plan not found')
  const access = await checkCarePlanAccess(db, {
    patientId: plan.patientId,
    patientUserId: plan.patient.userId,
    requesterUserId: session.userId,
  })
  if (!access.allowed && session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN') {
    return forbidden('Caregiver access needs the patient\u2019s recorded consent')
  }
  const gate = await requireFeature(plan.patient.userId, 'patient.care_plan', { role: session.role })
  if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })
  const { patient: _patient, ...rest } = plan
  return ok({ carePlan: shapeCarePlan(rest), access: access.via })
}

async function patchHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const parsedParams = parseParams(await params, paramsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const authGate = await roleGate(req, ['PATIENT', 'ADMIN', 'SUPER_ADMIN'])
  if (!authGate.session) return authGate.response
  const session = authGate.session

  const plan = await loadPlan(parsedParams.data.id)
  if (!plan) return notFound('Care plan not found')
  // Mutations are owner-only — consent grants caregiver READ, never write.
  const isOwner = plan.patient.userId === session.userId
  if (!isOwner && session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN') {
    return forbidden('Only the patient can change their care plan')
  }
  const gate = await requireFeature(plan.patient.userId, 'patient.care_plan', { role: session.role })
  if (!gate.ok) return NextResponse.json(gate.body, { status: gate.status })

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data
  const now = new Date()

  const planData: any = {}
  if (body.title !== undefined) planData.title = body.title
  if (body.conditions !== undefined) planData.conditions = JSON.stringify(body.conditions)
  if (body.notes !== undefined) planData.notes = body.notes
  if (body.status !== undefined) planData.status = body.status
  if (body.reviewAt !== undefined) {
    const reviewAt = parseDate(body.reviewAt)
    if (reviewAt === 'invalid') return badRequest('reviewAt must be an ISO date')
    planData.reviewAt = reviewAt
  }
  if (Object.keys(planData).length) {
    await careDb.carePlan.update({ where: { id: plan.id }, data: planData })
  }

  if (body.addItem) {
    const startAt = parseDate(body.addItem.startAt) ?? now
    const endAt = parseDate(body.addItem.endAt)
    if (startAt === 'invalid' || endAt === 'invalid') {
      return badRequest('item startAt/endAt must be ISO dates')
    }
    await careDb.carePlanItem.create({
      data: {
        carePlanId: plan.id,
        type: body.addItem.type,
        title: body.addItem.title,
        medicineName: body.addItem.medicineName ?? null,
        labTestName: body.addItem.labTestName ?? null,
        doctorName: body.addItem.doctorName ?? null,
        intervalDays: body.addItem.intervalDays,
        startAt,
        endAt,
        nextDueAt: computeItemNextDue({ ...body.addItem, startAt, endAt, status: 'ACTIVE' }),
        reminderLeadDays: body.addItem.reminderLeadDays ?? 3,
        notes: body.addItem.notes ?? null,
        status: 'ACTIVE',
      },
    })
  }

  if (body.itemUpdate) {
    const item = plan.items.find((i: any) => i.id === body.itemUpdate!.itemId)
    if (!item) return notFound('Care plan item not found')
    const data: any = {}
    if (body.itemUpdate.status) data.status = body.itemUpdate.status
    if (body.itemUpdate.intervalDays) data.intervalDays = body.itemUpdate.intervalDays
    data.nextDueAt = computeItemNextDue({
      ...item,
      intervalDays: data.intervalDays ?? item.intervalDays,
      status: data.status ?? item.status,
    })
    await careDb.carePlanItem.update({ where: { id: item.id }, data })
  }

  if (body.completion) {
    const item = plan.items.find((i: any) => i.id === body.completion!.itemId)
    if (!item) return notFound('Care plan item not found')
    const dueAt = parseDate(body.completion.dueAt) ?? computeItemNextDue(item) ?? now
    if (dueAt === 'invalid') return badRequest('completion dueAt must be an ISO date')
    await careDb.carePlanItemCompletion.create({
      data: {
        itemId: item.id,
        dueAt,
        status: body.completion.status,
        completedAt: body.completion.status === 'DONE' ? now : null,
        note: body.completion.note ?? null,
      },
    })
    if (body.completion.status === 'DONE') {
      const lastDoneAt = now
      await careDb.carePlanItem.update({
        where: { id: item.id },
        data: { lastDoneAt, nextDueAt: computeItemNextDue({ ...item, lastDoneAt }) },
      })
    }
  }

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'CARE_PLAN_UPDATED',
      resourceType: 'CarePlan',
      resourceId: plan.id,
      metadata: JSON.stringify({
        fields: Object.keys(planData),
        addItem: Boolean(body.addItem),
        itemUpdate: Boolean(body.itemUpdate),
        completion: body.completion?.status ?? null,
      }),
    },
  }).catch(() => {})

  const updated = await loadPlan(plan.id)
  const { patient: _patient, ...rest } = updated
  return ok({ carePlan: shapeCarePlan(rest, now) })
}

export const GET = withObservability({ name: 'care-plans.get' }, getHandler)
export const PATCH = withObservability({ name: 'care-plans.update' }, patchHandler)
