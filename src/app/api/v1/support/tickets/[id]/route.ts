import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, notFound, requireSession, requireRole } from '@/lib/api'

export const runtime = 'nodejs'

// GET /api/v1/support/tickets/[id] — ticket detail + all messages
// Owner sees own; admin/agent sees any.
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')
  const { id } = await ctx.params

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    include: { messages: { orderBy: { createdAt: 'asc' } }, user: { select: { id: true, name: true, email: true, role: true } } },
  })
  if (!ticket) return notFound('Ticket not found')

  const isAdmin = ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)
  if (!isAdmin && ticket.userId !== session.userId) return notFound('Ticket not found')

  return ok({ ticket })
}

// PATCH /api/v1/support/tickets/[id] — update status (admin/agent only)
// Body: { status: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED', priority? }
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const session = await requireRole(req, ['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'])
  if (!session) return badRequest('Admin or support agent access required')
  const { id } = await ctx.params

  const ticket = await db.supportTicket.findUnique({ where: { id } })
  if (!ticket) return notFound('Ticket not found')

  const body = await req.json().catch(() => ({} as any))
  const validStatuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']
  const status = body.status
  if (!status || !validStatuses.includes(status)) return badRequest('Invalid status')

  const data: any = { status }
  if (body.priority && ['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(body.priority)) {
    data.priority = body.priority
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

  return ok({ ticket: updated })
}
