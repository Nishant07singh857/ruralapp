import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, roleGate, sessionGate } from '@/lib/api'
import { normalizePriority, slaDueTimes, withSla } from '@/lib/support-sla'
import { z } from 'zod'
import { parseBody, parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const patchBodySchema = z.object({
  status: z.string().trim().max(100).nullable().optional(),
  priority: z.string().trim().max(100).nullable().optional(),
})

const patchParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// GET /api/v1/support/tickets/[id] — ticket detail + all messages + SLA state.
// Owner sees own; admin/agent sees any.
async function GETHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await ctx.params, getParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' } }, user: { select: { id: true, name: true, email: true, role: true } } },
  })
  if (!ticket) return notFound('Ticket not found')

  const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)
  if (!isAdmin && ticket.userId !== session.userId) return notFound('Ticket not found')

  return ok({ ticket: withSla(ticket) })
}

// PATCH /api/v1/support/tickets/[id] — update status (admin/agent only)
// Body (unchanged): { status: 'OPEN'|'IN_PROGRESS'|'RESOLVED'|'CLOSED', priority? }
// Priority change recomputes SLA due times from createdAt (not from now, so
// re-prioritizing cannot erase an existing breach). RESOLVED/CLOSED stamps
// resolvedAt; reopening clears it.
async function PATCHHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'])
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await ctx.params, patchParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const ticket = await db.supportTicket.findUnique({ where: { id } })
  if (!ticket) return notFound('Ticket not found')

  const parsedBody = await parseBody(req, patchBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const validStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']
  const status = body.status
  if (!status || !validStatuses.includes(status)) return badRequest('Invalid status')

  const data: any = { status }
  const priority = normalizePriority(body.priority)
  if (priority && priority !== ticket.priority) {
    data.priority = priority
    const due = slaDueTimes(priority, ticket.createdAt)
    data.firstResponseDueAt = due.firstResponseDueAt
    data.resolutionDueAt = due.resolutionDueAt
  }
  if ((status === 'RESOLVED' || status === 'CLOSED') && !ticket.resolvedAt) {
    data.resolvedAt = new Date()
  }
  if ((status === 'OPEN' || status === 'IN_PROGRESS') && ticket.resolvedAt) {
    data.resolvedAt = null
  }

  const updated = await db.supportTicket.update({ where: { id }, data })

  // Notify ticket owner
  await db.notification.create({
    data: {
      userId: ticket.userId,
      type: 'SUPPORT_TICKET_UPDATED',
      title: 'Support ticket updated',
      message: `Your ticket "${ticket.subject}" is now ${status.replace(/_/g, ' ').toLowerCase()}.`,
      data: JSON.stringify({ ticketId: ticket.id, status }),
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'SUPPORT_TICKET_STATUS_UPDATED',
      resourceType: 'SupportTicket',
      resourceId: ticket.id,
      metadata: JSON.stringify({ from: ticket.status, to: status, priority: data.priority }),
    },
  })

  return ok({ ticket: withSla(updated) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const PATCH = withApiErrorEnvelope(PATCHHandler)
