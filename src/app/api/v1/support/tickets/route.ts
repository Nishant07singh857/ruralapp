import { emitEvent } from '@/lib/analytics'
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, sessionGate } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'
import { priorityForCategory, slaDueTimes, withSla } from '@/lib/support-sla'
import { z } from 'zod'
import { parseBody, idSchema, longTextSchema, scalarSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  category: z.string().trim().max(100).nullable().optional(),
  subject: scalarSchema.nullable().optional(),
  description: longTextSchema.nullable().optional(),
  orderId: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

const CATEGORIES = ['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND']

// GET /api/v1/support/tickets — current user's tickets (with last message
// preview + SLA state). Admin/agent: own tickets here; use the admin
// endpoint for the full queue (unchanged scoping).
async function GETHandler(req: NextRequest) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const tickets = await db.supportTicket.findMany({
    where: { userId: session.userId },
    include: {
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { updatedAt: 'desc' },
  })
  const items = tickets.map((t: any) => withSla(t))
  return ok({ items, total: items.length })
}

// POST /api/v1/support/tickets — create ticket
// Body (unchanged): { category, subject, description, orderId? }
// Priority auto-derived from category; first-response/resolution SLA due
// times stamped at creation (src/lib/support-sla.ts).
async function POSTHandler(req: NextRequest) {
  const gate = await sessionGate(req)
  if (!gate.session) return gate.response
  const session = gate.session

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const { category, subject, description, orderId } = body || {}
  if (!CATEGORIES.includes(category)) return badRequest('Invalid category')
  const subj = (subject || '').toString().trim()
  if (!subj) return badRequest('subject required')
  if (subj.length > 200) return badRequest('subject too long (max 200 chars)')
  const desc = description ? String(description).slice(0, 4000) : null

  const priority = priorityForCategory(category)
  const now = new Date()
  const { firstResponseDueAt, resolutionDueAt } = slaDueTimes(priority, now)

  const ticket = await db.supportTicket.create({
    data: {
      userId: session.userId,
      category,
      subject: subj,
      description: desc,
      status: 'OPEN',
      priority,
      firstResponseDueAt,
      resolutionDueAt,
      orderId: orderId || null,
      messages: {
        create: {
          senderId: session.userId,
          senderRole: 'USER',
          content: desc || subj,
        },
      },
    },
    include: { messages: true },
  })

  // Notify admins
  await relay({
    channel: channels.role('ADMIN'),
    event: events.NOTIFICATION,
    payload: {
      type: 'SUPPORT_TICKET_CREATED',
      title: 'New support ticket',
      message: `${subj} (${category}, ${priority})`,
      ticketId: ticket.id,
    },
  })

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'SUPPORT_TICKET_CREATED',
      resourceType: 'SupportTicket',
      resourceId: ticket.id,
      metadata: JSON.stringify({ category, subject: subj, orderId: orderId || null, priority, firstResponseDueAt, resolutionDueAt }),
    },
  })

  void emitEvent({ event: 'support_created', aggregateType: 'support_ticket', aggregateId: ticket.id, actorId: session.userId, metadata: { status: ticket.status } })
  return ok({ ticket: withSla(ticket) })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
