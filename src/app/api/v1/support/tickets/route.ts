import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireSession, requireRole } from '@/lib/api'
import { relay, channels, events } from '@/lib/realtime'

export const runtime = 'nodejs'

const CATEGORIES = ['ORDER', 'PHARMACY', 'DOCTOR', 'PAYMENT', 'DELIVERY', 'ACCOUNT', 'PRESCRIPTION', 'REFUND']

// GET /api/v1/support/tickets — current user's tickets (with last message preview)
// Admin can pass `?all=1` to get all tickets (but use the /admin endpoint for that).
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')

  // For admin without scope, default to all tickets
  if (['ADMIN', 'SUPER_ADMIN', 'SUPPORT_AGENT'].includes(session.role)) {
    const tickets = await db.supportTicket.findMany({
      where: { userId: session.userId },
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    })
    return ok({ items: tickets, total: tickets.length })
  }

  const tickets = await db.supportTicket.findMany({
    where: { userId: session.userId },
    include: {
      messages: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { updatedAt: 'desc' },
  })
  return ok({ items: tickets, total: tickets.length })
}

// POST /api/v1/support/tickets — create ticket
// Body: { category, subject, description, orderId? }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  const { category, subject, description, orderId } = body || {}
  if (!CATEGORIES.includes(category)) return badRequest('Invalid category')
  const subj = (subject || '').toString().trim()
  if (!subj) return badRequest('subject required')
  if (subj.length > 200) return badRequest('subject too long (max 200 chars)')
  const desc = description ? String(description).slice(0, 4000) : null

  const ticket = await db.supportTicket.create({
    data: {
      userId: session.userId,
      category,
      subject: subj,
      description: desc,
      status: 'OPEN',
      priority: 'NORMAL',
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
      message: `${subj} (${category})`,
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
      metadata: JSON.stringify({ category, subject: subj, orderId: orderId || null }),
    },
  })

  return ok({ ticket })
}
