import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { ok, badRequest, requireRole } from '@/lib/api'
import { withRateLimit } from '@/lib/with-rate-limit'
import { withObservability } from '@/lib/with-observability'
import { ROLES } from '@/lib/constants';

export const runtime = 'nodejs'

type Recommendation = 'RESTOCK_URGENT' | 'RESTOCK_SOON' | 'OK' | 'OVERSTOCK'

interface ForecastRow {
  medicineId: string
  medicineName: string
  currentStock: number
  predictedDemand: number
  recommendation: Recommendation
  reason: string
}

const SYSTEM_PROMPT = `You are a demand forecasting assistant for a rural Indian pharmacy.
You receive the last 30 days of order items (medicine name, quantity, date) and the current inventory (medicine name, stock quantity, expiry).
Your job is to forecast the next 7 days of demand per medicine and recommend a stock action.

Return ONLY a JSON object (no markdown, no prose) with this exact schema:
{
  "narrative": string,             // 2-3 sentence summary in English
  "forecasts": [
    {
      "medicineName": string,      // exact medicine name as supplied
      "predictedDemand": number,   // predicted units needed in next 7 days (integer, >=0)
      "recommendation": "RESTOCK_URGENT" | "RESTOCK_SOON" | "OK" | "OVERSTOCK",
      "reason": string             // short reason (English)
    }
  ]
}

Recommendation rules (use these thresholds):
- RESTOCK_URGENT: predictedDemand > currentStock (will run out)
- RESTOCK_SOON:   predictedDemand >= currentStock * 0.6 AND predictedDemand <= currentStock
- OK:             predictedDemand < currentStock * 0.6 (comfortable)
- OVERSTOCK:      currentStock > predictedDemand * 3 AND currentStock > 20 (too much)

If no historical data exists for a medicine, predict 0 demand and recommendation OK with reason "no recent sales data".
Output JSON only. No \`\`\`json fences. No prose outside the JSON.`

function safeParseForecast(raw: string): { narrative: string; forecasts: any[] } | null {
  let cleaned = String(raw || '').trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim()
  }
  const first = cleaned.indexOf('{')
  const last = cleaned.lastIndexOf('}')
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1)
  try {
    const parsed = JSON.parse(cleaned)
    if (parsed && typeof parsed === 'object') {
      return {
        narrative: String(parsed.narrative || ''),
        forecasts: Array.isArray(parsed.forecasts) ? parsed.forecasts : [],
      }
    }
  } catch {}
  return null
}

export async function demandForecastHandler(req: NextRequest) {
  const session = await requireRole(req, ['PHARMACY_ADMIN', 'PHARMACIST', 'ADMIN'])
  if (!session) return badRequest('Authentication required')

  const body = await req.json().catch(() => ({} as any))
  let pharmacyId: string | undefined = body?.pharmacyId || session.pharmacyId
  if (!pharmacyId) {
    if (session.role === ROLES.ADMIN) {
      return badRequest('pharmacyId required (admin user)')
    }
    return badRequest('No pharmacy linked to your account')
  }

  // Verify pharmacy exists + caller has access (admins may query any pharmacy)
  if (session.role !== ROLES.ADMIN && session.pharmacyId !== pharmacyId) {
    return badRequest('You can only forecast for your own pharmacy')
  }

  const pharmacy = await db.pharmacy.findUnique({ where: { id: pharmacyId }, select: { id: true, name: true } })
  if (!pharmacy) return badRequest('Pharmacy not found')

  // Fetch last 30 days of order items for this pharmacy
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const orderItems = await db.orderItem.findMany({
    where: { order: { pharmacyId } },
    include: { order: { select: { createdAt: true, status: true } } },
    take: 5000,
  })
  // Filter to last 30 days server-side (Prisma can't easily filter on related createdAt)
  const recent = orderItems.filter((oi) => oi.order?.createdAt && oi.order.createdAt >= since)

  // Aggregate demand per medicineName (use medicineId if present, else medicineName)
  const demandMap = new Map<string, { medicineId: string | null; medicineName: string; units: number; lastSold: Date | null }>()
  for (const oi of recent) {
    const key = oi.medicineId || `name:${oi.medicineName}`
    const existing = demandMap.get(key)
    if (existing) {
      existing.units += oi.quantity
      if (oi.order?.createdAt && (!existing.lastSold || oi.order.createdAt > existing.lastSold)) {
        existing.lastSold = oi.order.createdAt
      }
    } else {
      demandMap.set(key, {
        medicineId: oi.medicineId,
        medicineName: oi.medicineName,
        units: oi.quantity,
        lastSold: oi.order?.createdAt ?? null,
      })
    }
  }

  // Fetch inventory for this pharmacy
  const inventory = await db.inventory.findMany({
    where: { pharmacyId },
    include: { medicine: { select: { name: true, genericName: true, category: true, prescriptionRequired: true } } },
    take: 500,
  })

  // Build combined context for LLM
  const demandLines = Array.from(demandMap.values()).map((d) => ({
    medicineName: d.medicineName,
    medicineId: d.medicineId,
    sold30d: d.units,
    lastSold: d.lastSold ? d.lastSold.toISOString().slice(0, 10) : null,
  }))
  const stockLines = inventory.map((i) => ({
    medicineId: i.medicineId,
    medicineName: i.medicine?.name,
    currentStock: i.quantity,
    availabilityStatus: i.availabilityStatus,
    expiry: i.expiryDate ? i.expiryDate.toISOString().slice(0, 10) : null,
    sellingPrice: i.sellingPrice,
  }))

  await db.auditLog.create({
    data: {
      actorId: session.userId,
      actorRole: session.role,
      action: 'AI_DEMAND_FORECAST',
      resourceType: 'Pharmacy',
      resourceId: pharmacyId,
      metadata: JSON.stringify({
        pharmacyId,
        orderItemCount: recent.length,
        inventoryCount: inventory.length,
        uniqueMedicinesSold: demandMap.size,
      }),
    },
  })

  // Handle empty-data case gracefully without calling the LLM
  if (recent.length === 0 && inventory.length === 0) {
    return ok({
      narrative: 'No order history or inventory data for this pharmacy yet. Forecast cannot be generated.',
      forecasts: [] as ForecastRow[],
    })
  }

  try {
    const ZAI = (await import('z-ai-web-dev-sdk')).default
    const zai = await ZAI.create()
    const completion = await zai.chat.completions.create({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content:
            `Pharmacy: ${pharmacy.name}\n` +
            `Last 30 days order items (aggregated):\n${JSON.stringify(demandLines)}\n\n` +
            `Current inventory:\n${JSON.stringify(stockLines)}`,
        },
      ],
      thinking: { type: 'disabled' },
    })
    const rawText = completion?.choices?.[0]?.message?.content || ''
    const parsed = safeParseForecast(rawText)

    // Build the final forecast rows — join LLM predictions with our inventory so we always show real stock
    const inventoryByName = new Map(inventory.map((i) => [i.medicine?.name, i]))
    const forecasts: ForecastRow[] = []
    if (parsed && Array.isArray(parsed.forecasts)) {
      for (const f of parsed.forecasts) {
        const medName = String(f?.medicineName ?? '').trim()
        if (!medName) continue
        const inv = inventoryByName.get(medName)
        const currentStock = inv?.quantity ?? 0
        const predicted = Math.max(0, Math.round(Number(f?.predictedDemand) || 0))
        const rec = (['RESTOCK_URGENT', 'RESTOCK_SOON', 'OK', 'OVERSTOCK'].includes(f?.recommendation)
          ? f.recommendation
          : 'OK') as Recommendation
        forecasts.push({
          medicineId: inv?.medicineId || '',
          medicineName: medName,
          currentStock,
          predictedDemand: predicted,
          recommendation: rec,
          reason: String(f?.reason ?? ''),
        })
      }
    }

    // If the LLM missed some inventory rows, add them with "no recent sales"
    const covered = new Set(forecasts.map((f) => f.medicineName))
    for (const inv of inventory) {
      const name = inv.medicine?.name
      if (!name || covered.has(name)) continue
      forecasts.push({
        medicineId: inv.medicineId,
        medicineName: name,
        currentStock: inv.quantity,
        predictedDemand: 0,
        recommendation: inv.quantity > 60 ? 'OVERSTOCK' : 'OK',
        reason: 'No recent sales data',
      })
    }

    const narrative = parsed?.narrative || `Forecasted ${forecasts.length} medicines for the next 7 days based on ${recent.length} order items in the last 30 days.`

    return ok({ narrative, forecasts })
  } catch (e: any) {
    console.error('[ai/demand-forecast] LLM error:', e)
    // Fallback: deterministic rule-based forecast without LLM
    const forecasts: ForecastRow[] = inventory.map((inv) => {
      const name = inv.medicine?.name || 'Unknown'
      const sold = demandMap.get(inv.medicineId || `name:${name}`)?.units || 0
      // crude 7-day projection: weekly = (30d / 30) * 7
      const predicted = Math.round((sold / 30) * 7)
      let rec: Recommendation = 'OK'
      if (predicted > inv.quantity) rec = 'RESTOCK_URGENT'
      else if (predicted >= inv.quantity * 0.6) rec = 'RESTOCK_SOON'
      else if (inv.quantity > predicted * 3 && inv.quantity > 20) rec = 'OVERSTOCK'
      return {
        medicineId: inv.medicineId,
        medicineName: name,
        currentStock: inv.quantity,
        predictedDemand: predicted,
        recommendation: rec,
        reason: `Sold ${sold} units in last 30 days; ~${predicted} expected next 7 days (rule-based fallback).`,
      }
    })
    return ok({
      narrative: 'AI forecasting was unavailable; showing a rule-based fallback forecast.',
      forecasts,
      error: e?.message || 'LLM forecast failed',
    })
  }
}

export const POST = withObservability(
  { name: 'ai.demand-forecast' },
  withRateLimit({ limit: 10, windowSec: 60, name: 'ai-demand-forecast', message: 'Too many forecast requests. Please slow down.' }, demandForecastHandler),
)
