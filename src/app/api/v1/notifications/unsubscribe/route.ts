import { NextRequest, NextResponse } from 'next/server'
import {
  isUnsubscribeConfigured,
  setPreferences,
  verifyUnsubscribeToken,
} from '@/lib/notifications/preferences'
import { z } from 'zod'
import { parseQuery, validateInput } from '@/lib/validation'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

const tokenSchema = z.string().max(2048)
const querySchema = z.object({ token: tokenSchema.optional() })

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Signed marketing unsubscribe (audit item 59), for email footers and
// RFC 8058 List-Unsubscribe one-click.
//  GET  ?token=...  -> confirmation page (mail scanners prefetch GETs,
//                      so GET never changes state)
//  POST ?token=...  -> actually opts out of MARKETING only.
// Transactional mail (OTP, order, care) keeps coming either way.

function page(title: string, body: string, status = 200): NextResponse {
  return new NextResponse(
    `<!doctype html><html lang="hi"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>${title} — Swasth</title></head>` +
      `<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.6">` +
      `<h1 style="font-size:1.4rem">${title}</h1>${body}</body></html>`,
    { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )
}

function tokenFrom(req: NextRequest): string {
  const parsed = parseQuery(req, querySchema)
  return parsed.ok ? parsed.data.token || '' : ''
}

async function GETHandler(req: NextRequest) {
  if (!isUnsubscribeConfigured()) {
    return page('Unsubscribe unavailable', '<p>Ye suvidha abhi uplabdh nahi hai. App ke Profile me jaakar offers band kar sakte hain.</p>', 503)
  }
  const userId = verifyUnsubscribeToken(tokenFrom(req))
  if (!userId) {
    return page('Link sahi nahi hai', '<p>Ye unsubscribe link valid nahi hai. App ke Profile me jaakar offers band kar sakte hain.</p>', 400)
  }
  const token = encodeURIComponent(tokenFrom(req))
  return page(
    'Offers band karein?',
    `<p>Isse sirf promotional offers band honge. OTP, order aur ilaaj se judi zaroori jaankari aati rahegi.</p>` +
      `<form method="post" action="/api/v1/notifications/unsubscribe?token=${token}">` +
      `<button type="submit" style="min-height:3rem;padding:0 1.5rem;border-radius:999px;border:0;background:#0b3b36;color:#fff;font-size:1rem">Haan, offers band karo</button></form>`,
  )
}

async function POSTHandler(req: NextRequest) {
  if (!isUnsubscribeConfigured()) {
    return page('Unsubscribe unavailable', '<p>Ye suvidha abhi uplabdh nahi hai.</p>', 503)
  }
  let token = tokenFrom(req)
  if (!token) {
    // One-click POSTs may carry the token in the form body instead.
    try {
      const form = await req.formData()
      const formToken = validateInput(tokenSchema, String(form.get('token') || ''))
      token = formToken.ok ? formToken.data : ''
    } catch {
      /* no form body */
    }
  }
  const userId = verifyUnsubscribeToken(token)
  if (!userId) {
    return page('Link sahi nahi hai', '<p>Ye unsubscribe link valid nahi hai.</p>', 400)
  }
  try {
    await setPreferences(userId, { marketingOptedOut: true })
  } catch {
    return page('Kuch gadbad hui', '<p>Offers band nahi ho paaye. App ke Profile se band kar sakte hain.</p>', 500)
  }
  const { db } = await import('@/lib/db')
  await db.auditLog
    .create({
      data: {
        actorId: userId,
        actorRole: 'SYSTEM',
        action: 'MARKETING_UNSUBSCRIBED',
        resourceType: 'User',
        resourceId: userId,
        metadata: JSON.stringify({ via: 'unsubscribe_link' }),
      },
    })
    .catch(() => undefined)
  return page(
    'Offers band ho gaye',
    '<p>Promotional offers ab nahi aayenge. OTP, order aur ilaaj se judi zaroori jaankari aati rahegi.</p>',
  )
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const GET = withApiErrorEnvelope(GETHandler)
export const POST = withApiErrorEnvelope(POSTHandler)
