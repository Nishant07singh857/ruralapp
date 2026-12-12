// Shared realtime channel-grant minting (mirrors orders/[id]/channel-grant).
// Grant format verified by mini-services/realtime-service:
//   v1.<base64url({sub, channel, exp})>.<base64url(HMAC-SHA256("v1.<payload>"))>
// Secret: REALTIME_CHANNEL_GRANT_SECRET, falling back to JWT_SECRET;
// same value must be set in the realtime service. Fail closed if unset.
// Ownership/participation MUST be checked by the caller before minting.
import { createHmac } from 'crypto'
import { ok, fail } from '@/lib/api'

export const GRANT_TTL_SEC = 15 * 60

export function mintChannelGrant(userId: string, channel: string) {
  const secret = process.env.REALTIME_CHANNEL_GRANT_SECRET || process.env.JWT_SECRET
  if (!secret) {
    return fail(
      { code: 'REALTIME_NOT_CONFIGURED', message: 'Realtime channel grants are not configured' },
      503,
    )
  }
  const exp = Math.floor(Date.now() / 1000) + GRANT_TTL_SEC
  const payload = Buffer.from(JSON.stringify({ sub: userId, channel, exp })).toString('base64url')
  const signature = createHmac('sha256', secret).update(`v1.${payload}`).digest('base64url')
  return ok({ channel, grant: `v1.${payload}.${signature}`, expiresAt: new Date(exp * 1000).toISOString() })
}
