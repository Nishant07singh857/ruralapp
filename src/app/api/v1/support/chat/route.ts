import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, unauthorized, fail, requireSession } from '@/lib/api'
import { checkConsent } from '@/lib/consent'
import { sanitiseClientChatMessages, minimisedSupportContext, aiProviderConfigured } from '@/lib/ai-safety'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, arraySchema } from '@/lib/validation'
import { log } from '@/lib/logger'

// Input validation (zod): unknown fields are stripped; see src/lib/validation.
const chatHandlerBodySchema = z.object({
  messages: arraySchema.nullable().optional(),
})


export const runtime = 'nodejs'

const SYSTEM_PROMPT = `You are "Swasth Saathi", a friendly healthcare support assistant for a rural-focused medicine discovery & pharmacy platform called Swasth.

Your job:
- Help patients track their orders, understand order statuses, find medicines, understand how to upload prescriptions, and route them to pharmacies or support.
- Be conversational and helpful. Reply in the SAME language the user uses (English, Hindi, or Hinglish/Roman Hindi). Examples:
  - User: "Meri medicine kab aayegi?" → Reply in Hinglish: "Aapke order ki current status dekhne ke liye main aapko 'My Orders' section le ja sakta hoon..."
  - User: "Where is my order?" → Reply in English.
  - User: "दवा कैसे ढूंढें" → Reply in Devanagari Hindi.

Strict safety rules (you MUST follow these):
- NEVER diagnose, prescribe, suggest medicines, or change dosages.
- NEVER say "take this medicine" or "you have X disease".
- If a user describes symptoms, gently tell them to consult a doctor and offer to help book a doctor appointment.
- If a user asks for an emergency (chest pain, breathing trouble, severe bleeding, unconscious), immediately tell them to call 112 (India emergency number) and go to the nearest hospital. Do not try to handle it yourself.
- Always clarify that AI is assistance, not a medical decision.
- If you don't know specific order/account details, tell the user you'd look it up from the system and route them to support.

Be concise (2-4 sentences usually). Be warm and clear. Avoid long disclaimers unless needed.

You have access to a minimised, status-only context of the patient's recent orders & medicine requests (provided by the platform; medicine names and amounts are intentionally withheld). Use it to answer status questions naturally. If context is empty, don't invent data. Never ask the patient to paste prescriptions, reports, OTPs or ID numbers.

When giving steps, use numbered lists. When asked about pricing or availability, explain that the platform shows real-time pharmacy availability with freshness timestamps.`

async function chatHandler(req: NextRequest) {
  // Auth is REQUIRED (report §9 item 7): no unauthenticated LLM access,
  // no GUEST/demo path. The session result is enforced, never ignored.
  const session = await requireSession(req)
  if (!session) return unauthorized('Authentication required')

  const parsedBody = await parseBody(req, chatHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  // Prompt-injection defence: client assistant/system turns are stripped;
  // only capped user messages reach the provider.
  const sanitised = sanitiseClientChatMessages(body.messages)
  if (!sanitised.ok) return badRequest(sanitised.error || 'messages required')

  // Resolve the patient row even when the JWT lacks patientId, so the
  // consent check and context scoping cannot be bypassed by a stale claim.
  const patientId = session.patientId
    || (await db.patient.findUnique({ where: { userId: session.userId }, select: { id: true } }))?.id
    || null

  // DPDP AI consent BEFORE any patient data (or the patient's own words,
  // which may contain health details) goes to the external AI provider.
  if (patientId) {
    const consent = await checkConsent(patientId, 'AI_PROCESSING')
    if (!consent.allowed) {
      return fail(
        { code: 'AI_CONSENT_REQUIRED', message: 'Please allow AI processing in Privacy & Consents before using support chat.' },
        403,
      )
    }
  }
  // Production: no confirmed provider DPA = no external AI call.
  if (!aiProviderConfigured()) {
    return ok({ reply: 'माफ़ कीजिए, AI सहायता अभी उपलब्ध नहीं है। कृपया सपोर्ट टीम से संपर्क करें।', errorCode: 'AI_PROVIDER_NOT_CONFIGURED' })
  }

  // Minimised context: order/request STATUS only — no medicine names,
  // pharmacy names, amounts, order codes or addresses leave the platform.
  let contextBlock = 'Signed-in staff/support user. No patient context is shared with you.'
  if (patientId) {
    const [orders, requests] = await Promise.all([
      db.order.findMany({
        where: { patientId },
        select: { status: true, fulfilmentType: true, delivery: { select: { status: true, etaMinutes: true } } },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      db.medicineRequest.findMany({
        where: { patientId },
        select: { status: true, _count: { select: { responses: true } } },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
    ])
    contextBlock = minimisedSupportContext(
      orders.map((o) => ({
        status: o.status, fulfilmentType: o.fulfilmentType,
        deliveryStatus: o.delivery?.status ?? null, etaMinutes: o.delivery?.etaMinutes ?? null,
      })),
      requests.map((r) => ({ status: r.status, responseCount: r._count.responses })),
    )
  }

  const llmMessages: Array<{ role: 'assistant' | 'user'; content: string }> = [
    { role: 'assistant', content: `${SYSTEM_PROMPT}\n\n${contextBlock}` },
    ...sanitised.messages,
  ]

  try {
    const { getZaiClient } = await import('@/lib/ai-client')
    const zai = await getZaiClient()
    const completion = await zai.chat.completions.create({
      messages: llmMessages,
      thinking: { type: 'disabled' },
    })
    const reply = completion.choices?.[0]?.message?.content || 'Sorry, I could not generate a response right now.'
    return ok({ reply })
  } catch (e: any) {
    log.error({ msg: '[support/chat] LLM error:', err: e })
    return ok({ reply: 'माफ़ कीजिए, मुझे अभी तकनीकी समस्या है। कृपया थोड़ी देर बाद कोशिश करें या सपोर्ट टीम से संपर्क करें।' })
  }
}

export const POST = withObservability(
  { name: 'support.chat' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'support-chat', message: 'Too many chat messages. Please slow down.' }, chatHandler),
)
