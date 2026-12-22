// Patient-ko ETA kab dikhe.
//
// Re-audit 2026-12-21: Rx-pending (REQUESTED, gate PENDING) order par
// "ETA ~60 min" dikh raha tha — order create hote hi delivery row me
// etaMinutes: 60 ghada ja raha tha, bina partner, bina approval.
// Jad fix: create par etaMinutes null (asal ETA partner assign /
// location estimate par hi banta hai). Ye guard purane orders ke liye
// bhi hai jinke DB me woh ghada 60 pada hai: ETA sirf tab jab pharmacy
// ne order confirm kar diya ho (CONFIRMED ke baad ke states).

export const ETA_VISIBLE_ORDER_STATUSES = [
  'CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
] as const

export function shouldShowOrderEta(
  orderStatus: string | null | undefined,
  etaMinutes: number | null | undefined,
): boolean {
  return (
    etaMinutes != null &&
    etaMinutes > 0 &&
    !!orderStatus &&
    (ETA_VISIBLE_ORDER_STATUSES as readonly string[]).includes(orderStatus)
  )
}
