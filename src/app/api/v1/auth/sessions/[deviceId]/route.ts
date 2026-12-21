// DELETE /api/v1/auth/sessions/:deviceId — revoke one own device.
// Sets revokedAt when the proposed column exists; otherwise deletes the
// UserDevice row (removes push registration). Ownership enforced:
// another user's device id returns 404, never 403 (no existence leak).
// Note: until JWTs carry deviceId, this does not kill that device's
// existing JWT — use revoke-all for immediate session invalidation.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { ok, fail, unauthorized, requireSession } from '@/lib/api'
import { idSchema, parseParams } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any
const paramsSchema = z.object({ deviceId: idSchema })

async function DELETEHandler(
  req: NextRequest,
  { params }: { params: Promise<{ deviceId: string }> },
) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const parsed = parseParams(await params, paramsSchema)
  if (!parsed.ok) return parsed.response

  const device = await db.userDevice.findFirst({
    where: { id: parsed.data.deviceId, userId: session.userId },
  })
  if (!device) return fail({ code: 'NOT_FOUND', message: 'Device not found' }, 404)

  try {
    await dbx.userDevice.update({
      where: { id: device.id },
      data: { revokedAt: new Date(), fcmToken: null },
    })
  } catch {
    // revokedAt column not migrated yet — delete the registration row.
    await db.userDevice.delete({ where: { id: device.id } })
  }
  try {
    await db.auditLog.create({
      data: {
        actorId: session.userId,
        actorRole: session.role,
        action: 'DEVICE_REVOKED',
        resourceType: 'UserDevice',
        resourceId: device.id,
      },
    })
  } catch { /* best-effort */ }
  return ok({ revoked: true, deviceId: device.id })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const DELETE = withApiErrorEnvelope(DELETEHandler)
