import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, sessionGate } from '@/lib/api'
import { relay } from '@/lib/realtime'
import { z } from 'zod'
import { parseBody, parseParams, idSchema, longTextSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const postBodySchema = z.object({
  content: longTextSchema.nullable().optional(),
})


// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const getParamsSchema = z.object({
  id: idSchema,
})

const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

const CHANNEL = (id: string) => `ticket:${id}`

// GET /api/v1/support/tickets/[id]/messages — list messages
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

  const ticket = await db.supportTicket.findUnique({ where: { id }, select: { id: true, userId: true } })
  if (!ticket) return notFound('Ticket not found')
  const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)
  if (!isAdmin && ticket.userId !== session.userId) return notFound('Ticket not found')

  const messages = await db.supportMessage.findMany({
    where: { ticketId: id },
    orderBy: { createdAt: 'asc' },
  })
  return ok({ items: messages, total: messages.length })
}

// POST /api/v1/support/tickets/[id]/messages — add a message
// Body: { content }
// Admin/agent posts as AGENT; patient posts as USER.
async function POSTHandler(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session
  const parsedParams = parseParams(await ctx.params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const ticket = await db.supportTicket.findUnique({ where: { id }, select: { id: true, userId: true, status: true, firstRespondedAt: true } })
  if (!ticket) return notFound('Ticket not found')
  const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)
  if (!isAdmin && ticket.userId !== session.userId) return notFound('Ticket not found')

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const content = (body.content || '').toString().trim()
  if (!content) return badRequest('content required')
  if (content.length > 4000) return badRequest('content too long (max 4000 chars)')

  const senderRole = isAdmin ? 'AGENT' : 'USER'
  const message = await db.supportMessage.create({
    data: {
      ticketId: id,
      senderId: session.userId,
      senderRole,
      content,
    },
  })

  // SLA: first staff reply stamps firstRespondedAt (once, never overwritten).
  // If user replied and ticket was RESOLVED/CLOSED, reopen it (clear
  // resolvedAt so the resolution SLA clock is live again).
  const ticketUpdate: any = {}
  if (isAdmin && !ticket.firstRespondedAt) ticketUpdate.firstRespondedAt = message.createdAt
  if (!isAdmin && (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED')) {
    ticketUpdate.status = 'IN_PROGRESS'
    ticketUpdate.resolvedAt = null
  }
  // If agent replied, mark as IN_PROGRESS (if OPEN)
  if (isAdmin && ticket.status === 'OPEN') ticketUpdate.status = 'IN_PROGRESS'
  if (Object.keys(ticketUpdate).length) {
    await db.supportTicket.update({ where: { id }, data: ticketUpdate })
  }

  // Realtime: emit 'ticket:message' on the ticket channel so subscribed clients refresh
  await relay({
    channel: CHANNEL(id),
    event: 'ticket:message',
    payload: { ticketId: id, messageId: message.id, senderRole, senderId: session.userId, content: content.slice(0, 200), createdAt: message.createdAt },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'SUPPORT_MESSAGE_SENT',
      resourceType: 'SupportTicket',
      resourceId: id,
      metadata: JSON.stringify({ messageId: message.id, senderRole, length: content.length }),
    },
  })

  return ok({ message })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
