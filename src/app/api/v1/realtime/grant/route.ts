import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { notFound, fail, badRequest, getSession } from '@/lib/api'
import { mintChannelGrant } from '@/lib/realtime-grant'
import { z } from 'zod'
import { parseBody, idSchema } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const postBodySchema = z.object({
  type: z.string().trim().max(100).nullable().optional(),
  id: z.union([z.literal(''), idSchema]).nullable().optional(),
})


export const runtime = 'nodejs'

// POST /api/v1/realtime/grant  Body: { type: 'request' | 'ticket', id }
// Generic grant endpoint (medicine-requests/** is another worker's
// partition, so the request grant lives here instead of under it).
// Mints a short-lived HMAC grant for `request:<id>` / `ticket:<id>`;
// the realtime service verifies it against the socket's JWT user.
//
// Request participation: the owning patient; a pharmacy that has
// responded to the request (owner user or member); admin. A pharmacy
// that has NOT responded gets no grant — it learns of new requests via
// its server-derived pharmacy:<id> room, not by listening to a
// specific patient's request channel. Non-participants get 404.
async function POSTHandler(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  const parsedBody = await parseBody(req, postBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const type = String(body.type || '')
  const id = String(body.id || '')
  if (!id || (type !== 'request' && type !== 'ticket')) {
    return badRequest("Body must be { type: 'request' | 'ticket', id }")
  }
  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN'

  if (type === 'ticket') {
    const ticket = await db.supportTicket.findUnique({ where: { id }, select: { id: true, userId: true } })
    if (!ticket || (ticket.userId !== session.userId && !isAdmin)) return notFound('Ticket not found')
    return mintChannelGrant(session.userId, `ticket:${id}`)
  }

  const request = await db.medicineRequest.findUnique({
    where: { id },
    select: {
      id: true,
      patient: { select: { userId: true } },
      responses: { select: { pharmacyId: true, pharmacy: { select: { userId: true } } } },
    },
  })
  if (!request) return notFound('Request not found')

  let allowed = isAdmin || request.patient?.userId === session.userId
  if (!allowed && (session.role === 'PHARMACY_ADMIN' || session.role === 'PHARMACIST')) {
    allowed = request.responses.some(
      (r) => r.pharmacyId === session.pharmacyId || r.pharmacy?.userId === session.userId,
    )
    if (!allowed && session.pharmacyId) {
      const member = await db.pharmacyMember.findUnique({
        where: { pharmacyId_userId: { pharmacyId: session.pharmacyId, userId: session.userId } },
        select: { id: true },
      })
      if (member) allowed = request.responses.some((r) => r.pharmacyId === session.pharmacyId)
    }
  }
  if (!allowed) return notFound('Request not found')

  return mintChannelGrant(session.userId, `request:${id}`)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
