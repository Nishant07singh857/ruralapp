import { NextRequest } from 'next/server'
import { ok, fail, getSession } from '@/lib/api'
import { isRazorpayConfigured } from '@/lib/payments/razorpay'

export const runtime = 'nodejs'

// GET /api/v1/payments/config
// Checkout preflight: tells the client whether online payment (UPI/Card via
// Razorpay) can actually be taken, so it can disable those options and
// default to COD *before* creating an order that cannot be paid online.
// Booleans only — no keys or other secrets ever leave the server.
export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return fail({ code: 'UNAUTHORIZED', message: 'Authentication required' }, 401)

  return ok({
    razorpayConfigured: isRazorpayConfigured(),
    codAvailable: true,
  })
}
