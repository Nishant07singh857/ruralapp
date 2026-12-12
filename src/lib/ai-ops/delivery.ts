// Delivery copilot drafts: batching suggestion + ETA message drafts.
// Partner/dispatcher decides; AI ops never reassigns and never messages.
import { makeDraft, normalizeAiOpsLang, type AiOpsDraft, type AiOpsLang } from './core'
import { estimateEtaMinutes } from '@/lib/delivery-assignment'

export interface DeliveryStop {
  deliveryId: string
  orderCode?: string | null
  pincode?: string | null
  latitude?: number | null
  longitude?: number | null
  status?: string | null
  etaMinutes?: number | null
}

function haversineKm(a: DeliveryStop, b: DeliveryStop): number | null {
  if (a.latitude == null || a.longitude == null || b.latitude == null || b.longitude == null) return null
  const R = 6371
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/** Greedy nearest-neighbour order from the first stop; same-pincode stops
 *  are grouped first when coordinates are missing. Suggestion only. */
export function routeBatchingSuggestion(stops: DeliveryStop[], now = new Date()): AiOpsDraft {
  const pending = stops.filter((s) => !['DELIVERED', 'FAILED', 'CANCELLED'].includes(String(s.status ?? '')))
  const withCoords = pending.filter((s) => s.latitude != null && s.longitude != null)
  const ordered: DeliveryStop[] = []
  const remaining = [...pending]
  if (remaining.length) ordered.push(remaining.shift()!)
  while (remaining.length) {
    const last = ordered[ordered.length - 1]
    remaining.sort((a, b) => {
      const da = haversineKm(last, a)
      const db = haversineKm(last, b)
      if (da != null && db != null) return da - db
      const pa = a.pincode && a.pincode === last.pincode ? 0 : 1
      const pb = b.pincode && b.pincode === last.pincode ? 0 : 1
      return pa - pb
    })
    ordered.push(remaining.shift()!)
  }
  let totalKm = 0
  let legsKnown = 0
  for (let i = 1; i < ordered.length; i++) {
    const d = haversineKm(ordered[i - 1], ordered[i])
    if (d != null) { totalKm += d; legsKnown++ }
  }
  const warnings: string[] = []
  if (!pending.length) warnings.push('No active deliveries supplied.')
  if (withCoords.length < pending.length) warnings.push('Some stops have no coordinates — order falls back to pincode grouping; partner verifies.')
  return makeDraft({
    kind: 'delivery.route-batching',
    confidence: pending.length ? 0.5 + 0.45 * (withCoords.length / pending.length) : 0.35,
    sources: [`active-deliveries:${pending.length}`],
    warnings,
    now,
    data: {
      suggestedOrder: ordered.map((s, i) => ({ sequence: i + 1, deliveryId: s.deliveryId, orderCode: s.orderCode ?? null, pincode: s.pincode ?? null })),
      estimatedRouteKm: legsKnown ? Math.round(totalKm * 10) / 10 : null,
      batchesByPincode: Object.entries(
        pending.reduce<Record<string, number>>((acc, s) => { const k = s.pincode ?? 'unknown'; acc[k] = (acc[k] ?? 0) + 1; return acc }, {}),
      ).map(([pincode, count]) => ({ pincode, count })),
      partnerMustConfirm: true,
    },
  })
}

const ETA_T: Record<AiOpsLang, string> = {
  en: 'Namaste, your medicine order {code} is on the way. Estimated arrival: about {eta} minutes. Please keep your phone reachable.',
  hi: 'Namaste, aapka medicine order {code} raaste me hai. Lagbhag {eta} minute me pahunchega. Kripya phone paas rakhein.',
  mr: 'Namaskar, tumcha medicine order {code} vatet aahe. Sumare {eta} minitant pohochel. Krupaya phone javal theva.',
  bn: 'Namaskar, apnar medicine order {code} pothe ache. Pray {eta} minute e pouchhabe. Doya kore phone kache rakhun.',
  ta: 'Vanakkam, ungal medicine order {code} vazhiyil ulladhu. Sumar {eta} nimidangalil vandhu serum. Dayavu seidhu phone arugil vaithirungal.',
}

export function etaMessageDraft(
  input: { deliveryId?: string; orderCode?: string | null; etaMinutes?: number | null; distanceKm?: number | null; language?: string },
  now = new Date(),
): AiOpsDraft {
  const lang = normalizeAiOpsLang(input.language)
  const eta = input.etaMinutes ?? (input.distanceKm != null ? estimateEtaMinutes(input.distanceKm) : null)
  const warnings: string[] = []
  if (eta == null) warnings.push('No ETA or distance supplied — partner must fill the time before sending.')
  if (!input.orderCode) warnings.push('No order code supplied.')
  return makeDraft({
    kind: 'delivery.eta-message',
    confidence: eta != null && input.orderCode ? 0.9 : eta != null ? 0.7 : 0.45,
    resourceId: input.deliveryId ?? null,
    sources: ['delivery-state', `language:${lang}`],
    warnings,
    now,
    data: {
      language: lang,
      etaMinutes: eta,
      draftMessage: ETA_T[lang].replace('{code}', input.orderCode ?? '').replace('{eta}', eta != null ? String(eta) : '[partner to fill]'),
      partnerMustSend: true,
    },
  })
}
