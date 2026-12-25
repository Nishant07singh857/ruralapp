import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession, roleGate, sessionGate } from '@/lib/api'
import { dbx, isSchemaPendingError, recomputeTargetRating } from '@/lib/delivery-ops'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'
import { log } from '@/lib/logger'

const patchBodySchema = z.object({
  hidden: z.boolean().nullable().optional(),
  moderated: z.boolean().nullable().optional(),
  action: z.enum(['APPROVE', 'HIDE', 'REJECT', 'UNHIDE']).nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const patchParamsSchema = z.object({
  id: idSchema,
})

const deleteParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/reviews/[id] — review detail
async function GETHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  const parsedParams = parseParams(await ctx.params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')
  // Hidden reviews visible only to owner or admin
  if (review.hidden && (!session || (session.userId !== review.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)))) {
    return notFound('Review not found')
  }
  return ok({ review })
}

// PATCH /api/v1/reviews/[id] — moderate (admin only)
// Body: { hidden?, moderated? }
async function PATCHHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await ctx.params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const data: any = {}
  if (typeof body.hidden === 'boolean') data.hidden = body.hidden
  if (typeof body.moderated === 'boolean') data.moderated = body.moderated
  if (body.action) {
    data.moderationStatus =
      body.action === 'APPROVE' || body.action === 'UNHIDE'
        ? 'APPROVED'
        : body.action === 'HIDE'
          ? 'HIDDEN'
          : 'REJECTED'
    data.hidden = data.moderationStatus !== 'APPROVED'
    data.moderated = true
    data.moderatedBy = session.userId
    data.moderatedAt = new Date()
  }
  if (Object.keys(data).length === 0) return badRequest('Nothing to update')

  let updated: any
  try {
    updated = await dbx.review.update({ where: { id }, data })
  } catch (err) {
    if (!isSchemaPendingError(err)) throw err
    const { moderationStatus: _ms, moderatedBy: _mb, moderatedAt: _ma, ...legacy } = data
    updated = await db.review.update({ where: { id }, data: legacy })
  }

  await recomputeTargetRating(review.targetType, review.targetId).catch((err) =>
    log.error({ msg: '[reviews] rating recompute failed:', err: err }),
  )

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_MODERATED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ hidden: data.hidden, moderated: data.moderated }),
    },
  })

  return ok({ review: updated })
}

// DELETE /api/v1/reviews/[id] — owner only
async function DELETEHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await ctx.params, deleteParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data
  const review = await db.review.findUnique({ where: { id } })
  if (!review) return notFound('Review not found')
  if (review.userId !== session.userId && !['ADMIN', 'SUPER_ADMIN'].includes(session.role)) {
    return badRequest('You can only delete your own reviews')
  }

  await db.review.delete({ where: { id } })

  await recomputeTargetRating(review.targetType, review.targetId).catch((err) =>
    log.error({ msg: '[reviews] rating recompute failed:', err: err }),
  )

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'REVIEW_DELETED',
      resourceType: 'Review',
      resourceId: review.id,
      metadata: JSON.stringify({ targetType: review.targetType, targetId: review.targetId }),
    },
  })

  return ok({ deleted: true })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
export const DELETE = withApiErrorEnvelope(DELETEHandler)
