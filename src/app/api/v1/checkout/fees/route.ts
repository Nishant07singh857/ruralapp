import { ok } from '@/lib/api'
import { checkoutFeesFromEnv } from '@/lib/checkout-fees'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

// GET /api/v1/checkout/fees — public, config-driven checkout fees so
// the client display total always matches the server order total
// (audit D-21). No auth: fees are published pricing, not user data.
async function GETHandler() {
  return ok(checkoutFeesFromEnv())
}

export const GET = withApiErrorEnvelope(GETHandler)
