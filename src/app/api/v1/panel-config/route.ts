import { NextRequest } from 'next/server'
import { ok, roleGate } from '@/lib/api'
import { isAshaPanelEnabled, setAshaPanelEnabled } from '@/lib/panel-config'
import { db } from '@/lib/db'
import { z } from 'zod'
import { parseBody } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET: any signed-in user (shell/login entry check). PATCH: admin only.
// Public read: login/register entry + shell need it before/without a
// session; the flag itself is not sensitive.
export const GET = withApiErrorEnvelope(async () => {
  return ok({ ashaPanelEnabled: await isAshaPanelEnabled() })
})

const patchSchema = z.object({ ashaPanelEnabled: z.boolean() })

export const PATCH = withApiErrorEnvelope(async (req: NextRequest) => {
  const gate = await roleGate(req, ['ADMIN', 'SUPER_ADMIN'])
  if (!gate.session) return gate.response
  const parsed = await parseBody(req, patchSchema)
  if (!parsed.ok) return parsed.response
  await setAshaPanelEnabled(parsed.data.ashaPanelEnabled, gate.session.userId)
  await db.auditLog.create({
    data: {
      actorId: gate.session.userId,
      actorRole: gate.session.role,
      action: parsed.data.ashaPanelEnabled ? 'PANEL_ASHA_ENABLED' : 'PANEL_ASHA_DISABLED',
      resourceType: 'PlatformSetting',
      resourceId: 'panel.asha.enabled',
    },
  }).catch(() => {})
  return ok({ ashaPanelEnabled: parsed.data.ashaPanelEnabled })
})
