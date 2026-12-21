// POST /api/v1/asha/danger-check — khatra jaanch, save NAHI hota.
// { kind, signs, systolic?, diastolic?, tempC?, weightKg?, highRisk? }
// -> { result: RED|YELLOW|GREEN, reasons: [...] }
// App nidaan nahi karta; doctor ka faisla aakhri hai, shaq ho to bhejo.
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { ok } from '@/lib/api'
import { parseBody } from '@/lib/validation'
import { evaluateDanger } from '@/lib/asha'
import { requireAshaWorker, signsSchema } from '../_shared'
import { withApiErrorEnvelope } from '@/lib/api-error-envelope'

export const runtime = 'nodejs'

const bodySchema = z.object({
  kind: z.enum(['MOTHER', 'CHILD', 'ADULT']),
  signs: signsSchema,
  systolic: z.number().int().min(40).max(300).optional(),
  diastolic: z.number().int().min(20).max(200).optional(),
  tempC: z.number().min(25).max(45).optional(),
  weightKg: z.number().gt(0).lt(300).optional(),
  highRisk: z.union([z.boolean(), signsSchema]).optional(),
})

async function POSTHandler(req: NextRequest) {
  const gate = await requireAshaWorker(req)
  if (!gate.worker) return gate.response
  const parsed = await parseBody(req, bodySchema)
  if (!parsed.ok) return parsed.response
  const body = parsed.data

  const evaluation = evaluateDanger({
    kind: body.kind,
    signs: body.signs,
    systolic: body.systolic ?? null,
    diastolic: body.diastolic ?? null,
    tempC: body.tempC ?? null,
    weightKg: body.weightKg ?? null,
    highRisk: Array.isArray(body.highRisk) ? body.highRisk : body.highRisk ? ['high_risk_flag'] : [],
  })

  return ok(evaluation)
}

// Generic-500 envelope (audit item 15): uncaught errors never leak
// raw messages; see src/lib/api-error-envelope.ts.
export const POST = withApiErrorEnvelope(POSTHandler)
