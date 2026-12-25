// ASHA panel API — shared server helpers (asha/** aur doctor/asha-referrals).
// Niyam: ASHA sirf apne ilaake ke parivaar dekhegi (plan §5). Har query
// worker id se bandhi hai; dusri ASHA ka record 404 hai, 403 nahi
// (record hai hi nahi, ye bhi nahi batana).
import { z } from 'zod'
import type { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { fail, type MockSession, roleGate } from '@/lib/api'
import { evaluateDanger, type AshaMemberKind } from '@/lib/asha'
import { isAshaPanelEnabled } from '@/lib/panel-config'

export const ASHA_ROLE = 'ASHA_WORKER'

export type AshaWorkerRow = NonNullable<Awaited<ReturnType<typeof findWorker>>>

export async function findWorker(userId: string) {
  return db.ashaWorker.findUnique({ where: { userId } })
}

/**
 * Role + worker-profile gate.
 * - Session nahi -> 401, galat role -> 403 (roleGate)
 * - ASHA_WORKER hai par AshaWorker record nahi (admin ne ilaaka nahi
 *   joda) -> 404 ASHA_PROFILE_MISSING
 * - Worker inactive -> 403 ASHA_INACTIVE
 */
export async function requireAshaWorker(
  req: Request,
): Promise<
  | { session: MockSession; worker: AshaWorkerRow; response?: undefined }
  | { session?: undefined; worker?: undefined; response: NextResponse }
> {
  const gate = await roleGate(req, [ASHA_ROLE])
  if (!gate.session) return { response: gate.response }
  if (!(await isAshaPanelEnabled())) {
    return { response: fail({ code: 'ASHA_PANEL_DISABLED', message: 'ASHA panel abhi band hai. Admin se baat karein.' }, 403) }
  }
  const session = gate.session
  const worker = await findWorker(session.userId)
  if (!worker) {
    return {
      response: fail(
        { code: 'ASHA_PROFILE_MISSING', message: 'Aapka ASHA profile (gaon/ilaaka) abhi nahi juda hai. Admin se judwayein.' },
        404,
      ),
    }
  }
  if (!worker.active) {
    return { response: fail({ code: 'ASHA_INACTIVE', message: 'Aapka ASHA profile band hai. Admin se baat karein.' }, 403) }
  }
  return { session, worker }
}

export async function auditAsha(
  session: { userId: string; role: string },
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown> = {},
) {
  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action,
      resourceType,
      resourceId,
      metadata: JSON.stringify(metadata),
    },
  })
}

// ---- Shared zod tukde (visit/referral/sync teeno jagah ek jaise) ----

export const signKeySchema = z.string().trim().min(1).max(64)
export const signsSchema = z.array(signKeySchema).max(40).default([])

export const visitBodySchema = z.object({
  clientId: z.string().trim().min(8).max(128),
  memberId: z.string().trim().min(1).max(128),
  visitType: z.string().trim().min(1).max(32),
  // answers do roop me aa sakta hai: { signs: [...] } ya checklist ka
  // boolean map { severe_headache: true, ... } (frontend visit form).
  answers: z.record(z.string(), z.unknown()).default({}),
  signs: signsSchema.optional(),
  systolic: z.number().int().min(40).max(300).optional(),
  diastolic: z.number().int().min(20).max(200).optional(),
  tempC: z.number().min(25).max(45).optional(),
  weightKg: z.number().gt(0).lt(300).optional(),
  recordedAt: z.string().datetime().optional(),
})
export type VisitBody = z.infer<typeof visitBodySchema>

export const referralBodySchema = z.object({
  clientId: z.string().trim().min(8).max(128),
  memberId: z.string().trim().min(1).max(128),
  visitId: z.string().trim().min(1).max(128).optional(),
  reason: z.string().trim().min(1).max(500),
  signs: signsSchema,
  urgency: z.enum(['RED', 'YELLOW']),
})
export type ReferralBody = z.infer<typeof referralBodySchema>

/** Member is ASHA ke parivaar ka hai ya nahi — nahi to null (404). */
export async function ownMember(workerId: string, memberId: string) {
  return db.ashaMember.findFirst({
    where: { id: memberId, household: { ashaId: workerId } },
    include: { household: { select: { id: true, headName: true, village: true, landmark: true } } },
  })
}

function highRiskList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

/**
 * Visit banao ya clientId se maujooda lauta do (idempotent).
 * Nateeja hamesha server evaluateDanger se — client ka bheja result
 * kabhi record nahi hota. Galti par Error throw (sync use pakadta hai).
 */
export async function createVisitIdempotent(worker: AshaWorkerRow, body: VisitBody) {
  const existing = await db.ashaVisit.findUnique({ where: { clientId: body.clientId } })
  if (existing) {
    if (existing.ashaId !== worker.id) throw new Error('CLIENT_ID_CONFLICT')
    return { visit: existing, created: false }
  }
  const member = await ownMember(worker.id, body.memberId)
  if (!member) throw new Error('MEMBER_NOT_FOUND')

  const answerSigns = Array.isArray(body.answers.signs)
    ? (body.answers.signs as string[])
    : Object.entries(body.answers)
        .filter(([, v]) => v === true)
        .map(([k]) => k)
  const signs = [...new Set([...(body.signs ?? []), ...answerSigns])]
  const evaluation = evaluateDanger({
    kind: member.kind as AshaMemberKind,
    signs,
    systolic: body.systolic ?? null,
    diastolic: body.diastolic ?? null,
    tempC: body.tempC ?? null,
    weightKg: body.weightKg ?? null,
    highRisk: highRiskList(member.highRisk),
  })

  try {
    const visit = await db.ashaVisit.create({
      data: {
        ashaId: worker.id,
        memberId: member.id,
        clientId: body.clientId,
        visitType: body.visitType,
        answers: body.answers as object,
        systolic: body.systolic ?? null,
        diastolic: body.diastolic ?? null,
        tempC: body.tempC ?? null,
        weightKg: body.weightKg ?? null,
        result: evaluation.result,
        reasons: evaluation.reasons,
        recordedAt: body.recordedAt ? new Date(body.recordedAt) : new Date(),
      },
    })
    return { visit, created: true }
  } catch (e: any) {
    // Do sync ek saath: unique clientId par dusra jeeta — wahi lauta do.
    if (e?.code === 'P2002') {
      const raced = await db.ashaVisit.findUnique({ where: { clientId: body.clientId } })
      if (raced && raced.ashaId === worker.id) return { visit: raced, created: false }
    }
    throw e
  }
}

/**
 * Referral banao (status SENT + pehla event) ya clientId se maujooda
 * lauta do. visitId diya ho to wo bhi isi ASHA/member ka hona chahiye.
 */
export async function createReferralIdempotent(
  worker: AshaWorkerRow,
  actorUserId: string,
  body: ReferralBody,
) {
  const existing = await db.ashaReferral.findUnique({
    where: { clientId: body.clientId },
    include: { events: { orderBy: { createdAt: 'asc' } } },
  })
  if (existing) {
    if (existing.ashaId !== worker.id) throw new Error('CLIENT_ID_CONFLICT')
    return { referral: existing, created: false }
  }
  const member = await ownMember(worker.id, body.memberId)
  if (!member) throw new Error('MEMBER_NOT_FOUND')
  if (body.visitId) {
    const visit = await db.ashaVisit.findFirst({
      where: { id: body.visitId, ashaId: worker.id, memberId: member.id },
      select: { id: true },
    })
    if (!visit) throw new Error('VISIT_NOT_FOUND')
  }

  try {
    const referral = await db.$transaction(async (tx) => {
      const created = await tx.ashaReferral.create({
        data: {
          ashaId: worker.id,
          memberId: member.id,
          visitId: body.visitId ?? null,
          clientId: body.clientId,
          reason: body.reason,
          signs: body.signs,
          urgency: body.urgency,
          status: 'SENT',
        },
      })
      await tx.ashaReferralEvent.create({
        data: { referralId: created.id, status: 'SENT', actorId: actorUserId, note: body.reason },
      })
      return tx.ashaReferral.findUniqueOrThrow({
        where: { id: created.id },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      })
    })
    return { referral, created: true }
  } catch (e: any) {
    if (e?.code === 'P2002') {
      const raced = await db.ashaReferral.findUnique({
        where: { clientId: body.clientId },
        include: { events: { orderBy: { createdAt: 'asc' } } },
      })
      if (raced && raced.ashaId === worker.id) return { referral: raced, created: false }
    }
    throw e
  }
}

export const referralInclude = {
  member: {
    select: {
      id: true,
      name: true,
      kind: true,
      household: { select: { id: true, headName: true, village: true, landmark: true } },
    },
  },
  visit: {
    select: { id: true, visitType: true, systolic: true, diastolic: true, tempC: true, weightKg: true, result: true, recordedAt: true },
  },
  events: { orderBy: { createdAt: 'asc' as const } },
} as const

export const householdInclude = {
  members: {
    orderBy: { createdAt: 'asc' as const },
    include: {
      visits: { orderBy: { recordedAt: 'desc' as const }, take: 1, select: { result: true, recordedAt: true, visitType: true } },
      referrals: { where: { status: { not: 'CLOSED' } }, select: { urgency: true } },
    },
  },
} as const

export function shapeHousehold(h: any) {
  return {
    id: h.id,
    headName: h.headName,
    landmark: h.landmark,
    village: h.village,
    phone: h.phone,
    consentGiven: h.consentGiven,
    consentAt: h.consentAt,
    demo: h.demo,
    createdAt: h.createdAt,
    members: (h.members ?? []).map((m: any) => ({
      id: m.id,
      name: m.name,
      kind: m.kind,
      dob: m.dob,
      edd: m.edd,
      pregnancyWeek: m.pregnancyWeek,
      highRisk: Array.isArray(m.highRisk) && m.highRisk.length ? m.highRisk : null,
      birthWeightKg: m.birthWeightKg,
      patientUserId: m.patientUserId,
      // Khula laal referral band hue bina card laal hi rahega.
      lastResult: (m.referrals ?? []).some((r: any) => r.urgency === 'RED')
        ? 'RED'
        : (m.visits?.[0]?.result ?? null),
      lastVisitAt: m.visits?.[0]?.recordedAt ?? null,
    })),
    counts: {
      mothers: (h.members ?? []).filter((m: any) => m.kind === 'MOTHER').length,
      children: (h.members ?? []).filter((m: any) => m.kind === 'CHILD').length,
      adults: (h.members ?? []).filter((m: any) => m.kind === 'ADULT').length,
    },
  }
}

