import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { z } from 'zod'
import { parseBody, arraySchema } from '@/lib/validation'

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

You have access to a JSON context of the user's recent orders & active medicine requests (provided by the platform). Use it to answer status questions naturally. If context is empty, don't invent data.

When giving steps, use numbered lists. When asked about pricing or availability, explain that the platform shows real-time pharmacy availability with freshness timestamps.`

async function chatHandler(req: NextRequest) {
  const session = await requireRole(req, ['PATIENT', 'PHARMACY_ADMIN', 'PHARMACIST', 'DOCTOR', 'ADMIN', 'GUEST', 'DELIVERY_PARTNER'])
  // Allow unauthenticated demo usage with a degraded context (no orders).

  const parsedBody = await parseBody(req, chatHandlerBodySchema)
  if (!parsedBody.ok) return parsedBody.response
  const body = parsedBody.data as any
  const messages: Array<{ role: string; content: string }> = Array.isArray(body.messages) ? body.messages : []
  if (messages.length === 0) return badRequest('messages required')

  // Build a context string with the user's recent orders/requests (server-side, never trust client)
  let contextLines: string[] = []
  if (session?.patientId) {
    const [orders, requests] = await Promise.all([
      db.order.findMany({
        where: { patientId: session.patientId },
        include: { items: true, pharmacy: true, payment: true, delivery: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      db.medicineRequest.findMany({
        where: { patientId: session.patientId },
        include: { responses: { include: { pharmacy: true } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ])
    contextLines.push('User context (recent orders):')
    if (orders.length === 0) contextLines.push('- No recent orders.')
    for (const o of orders) {
      contextLines.push(
        `- Order ${o.orderCode}: status=${o.status}, total=₹${o.totalAmount}, pharmacy=${o.pharmacy?.name ?? 'N/A'}, fulfilment=${o.fulfilmentType}, delivery_status=${o.delivery?.status ?? 'N/A'}, eta=${o.delivery?.etaMinutes ?? 'N/A'} min, items=${o.items.map((i) => `${i.medicineName} ×${i.quantity}`).join(', ')}`
      )
    }
    contextLines.push('Active medicine requests:')
    if (requests.length === 0) contextLines.push('- No active requests.')
    for (const r of requests) {
      contextLines.push(
        `- "${r.medicineName}" × ${r.quantity}, status=${r.status}, responses=${r.responses.length} (${r.responses.map((x) => `${x.pharmacy.name}:${x.status}`).join('; ') || 'none yet'})`
      )
    }
  } else {
    contextLines.push('User is not signed in. Encourage them to sign in for personalized help.')
  }
  const contextBlock = contextLines.join('\n')

  // Convert to LLM message format (assistant role = system prompt per SDK convention)
  const llmMessages: Array<{ role: 'assistant' | 'user'; content: string }> = [
    { role: 'assistant', content: `${SYSTEM_PROMPT}\n\n${contextBlock}` },
    ...messages.map((m) => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'assistant' | 'user', content: m.content })),
  ]

  try {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    const zai = await ZAI.create()
    const completion = await zai.chat.completions.create({
      messages: llmMessages,
      thinking: { type: 'disabled' },
    })
    const reply = completion.choices?.[0]?.message?.content || 'Sorry, I could not generate a response right now.'
    return ok({ reply })
  } catch (e: any) {
    console.error('[support/chat] LLM error:', e)
    return ok({ reply: 'माफ़ कीजिए, मुझे अभी तकनीकी समस्या है। कृपया थोड़ी देर बाद कोशिश करें या सपोर्ट टीम से संपर्क करें।' })
  }
}

export const POST = withObservability(
  { name: 'support.chat' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'support-chat', message: 'Too many chat messages. Please slow down.' }, chatHandler),
)
