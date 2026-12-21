// GET /api/v1/auth/sessions — own registered devices (UserDevice).
// fcmToken is never returned (push credential). Honest scope: devices
// are push registrations today; JWTs are not device-bound until the
// integrator wires deviceId into the token (parts/D/notes.md).
// Revoke-all (tokenVersion) is the immediate session kill switch.
import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, unauthorized, requireSession } from '@/lib/api'
import { toDeviceView } from '@/lib/session-revocation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'
const dbx = db as any

async function GETHandler(req: NextRequest) {
  const session = await requireSession(req)
  if (!session) return unauthorized()
  const devices = await db.userDevice.findMany({
    where: { userId: session.userId },
    orderBy: { lastActiveAt: 'desc' },
    take: 50,
  })
  let tokenVersion: number | null = null
  try {
    const user = await dbx.user.findUnique({
      where: { id: session.userId },
      select: { tokenVersion: true },
    })
    tokenVersion = typeof user?.tokenVersion === 'number' ? user.tokenVersion : null
  } catch {
    tokenVersion = null // column not migrated yet
  }
  return ok({
    devices: devices.map((d: any) => toDeviceView(d)),
    tokenVersion,
    revokeAllAvailable: tokenVersion !== null,
  })
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
