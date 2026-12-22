// Admin dashboard "needs attention" counters.
//
// Re-audit 2026-12-21: dashboard "Verify registrations: 0" jabki verify
// page par 3 waiting the. Jad: /admin/registration-requests grouped
// object bhejta hai ({ pharmacies, doctors, labs, delivery, asha } —
// sab PENDING hi, server-filtered), par purana countOf pehle
// items/requests/... dhoondh kar khaali array par hi ruk jata tha aur
// hamesha 0 deta tha. Support count bhi galat endpoint
// (/admin/support — aisa route hai hi nahi; asal /admin/support/tickets)
// par ja raha tha. Ye counters asal API shapes ke hisaab se hain taaki
// dashboard aur queue pages ek hi ginati dikhayen.

const REGISTRATION_GROUPS = ['pharmacies', 'doctors', 'labs', 'delivery', 'asha'] as const

/** Verify-queue total: grouped pending registrations ka yog. */
export function countRegistrationQueue(data: unknown): number {
  if (!data || typeof data !== 'object') return 0
  const groups = data as Record<string, unknown>
  return REGISTRATION_GROUPS.reduce(
    (n, key) => n + (Array.isArray(groups[key]) ? (groups[key] as unknown[]).length : 0),
    0,
  )
}

const OPEN_STATUSES = new Set(['PENDING', 'OPEN', 'IN_PROGRESS'])

/**
 * Flat queue total ({ items } shape): sirf open/pending rows.
 * Support tickets `status` lete hain, licence queue
 * `verificationStatus`; bina status wali row server-filtered pending
 * mani jati hai (licences ?status=PENDING).
 */
export function countOpenQueue(data: unknown): number {
  if (!data || typeof data !== 'object') return 0
  const d = data as Record<string, unknown>
  const arr = [d.items, d.requests, d.tickets, d.licences].find(Array.isArray) as
    | Array<Record<string, unknown>>
    | undefined
  if (!arr) return 0
  return arr.filter((x) => {
    const status = (x?.status ?? x?.verificationStatus) as string | undefined
    return !status || OPEN_STATUSES.has(status)
  }).length
}
