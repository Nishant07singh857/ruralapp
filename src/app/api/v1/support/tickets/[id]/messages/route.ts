import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession, requireRole } from '@/lib/api'
import { relay } from '@/lib/realtime'

export const runtime = 'nodejs'

const CHANNEL = (id: string) => `ticket:${id}`

// GET /api/v1/support/tickets/[id]/messages — list messages
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')
  const { id } = await ctx.params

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
export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')
  const { id } = await ctx.params

  const ticket = await db.supportTicket.findUnique({ where: { id }, select: { id: true, userId: true, status: true } })
  if (!ticket) return notFound('Ticket not found')
  const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)
  if (!isAdmin && ticket.userId !== session.userId) return notFound('Ticket not found')

  const body = await req.json().catch(() => ({} as any))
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

  // If user replied and ticket was RESOLVED/CLOSED, reopen it
  if (!isAdmin && (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED')) {
    await db.supportTicket.update({ where: { id }, data: { status: 'IN_PROGRESS' } })
  }
  // If agent replied, mark as IN_PROGRESS (if OPEN)
  if (isAdmin && ticket.status === 'OPEN') {
    await db.supportTicket.update({ where: { id }, data: { status: 'IN_PROGRESS' } })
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
