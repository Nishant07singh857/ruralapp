import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { notFound, fail, getSession } from '@/lib/api'
import { mintChannelGrant } from '@/lib/realtime-grant'
import { z } from 'zod'
import { parseParams, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postParamsSchema = z.object({
  id: idSchema,
})


export const runtime = 'nodejs'

// POST /api/v1/support/tickets/[id]/channel-grant
// Mints a short-lived HMAC grant for the realtime `ticket:<id>` channel
// (the realtime service already accepts ticket: channels with a grant;
// until now no endpoint minted one, so subscribes failed closed).
// Allowed: the ticket owner, or staff (ADMIN/SUPER_ADMIN). Anyone else
// gets the same 404 as a nonexistent ticket — no existence leak.
async function POSTHandler(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)
  const parsedParams = parseParams(await params, postParamsSchema)
  if (!parsedParams.ok) return parsedParams.response
  const { id } = parsedParams.data

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    select: { id: true, userId: true },
  })
  if (!ticket) return notFound('Ticket not found')

  const allowed =
    ticket.userId === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'
  if (!allowed) return notFound('Ticket not found')

  return mintChannelGrant(session.userId, `ticket:${id}`)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
