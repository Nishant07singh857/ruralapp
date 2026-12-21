// Notification preferences + unsubscribe/opt-out (audit item 59).
//
// Rules (DPDP + TRAI-style separation):
//  - MARKETING (promotional offers/coupons/campaigns) needs BOTH the
//    existing DPDP MARKETING consent (src/lib/consent.ts, patient-level)
//    AND no opt-out here. Either one missing/revoked = no marketing send.
//  - TRANSACTIONAL (OTP, password reset, order/lab/appointment/refill/
//    care updates) is NEVER blocked by marketing opt-out. A user who
//    unsubscribes from offers still gets their login OTP and order SMS.
//  - Push channel switch (pushNotificationsEnabled) stops push only;
//    the in-app inbox and SMS/email transactional paths are unaffected.
//
// Storage: User.marketingOptOutAt (null = not opted out) +
// User.pushNotificationsEnabled. No cache: every check reads the DB so
// an opt-out stops the very next send, including outbox replays.

import crypto from 'crypto'

export type NotificationCategory = 'marketing' | 'transactional'

/** In-app Notification.type values that are promotional, not care. */
export const MARKETING_NOTIFICATION_TYPES = new Set([
  'MARKETING',
  'PROMOTION',
  'PROMO',
  'OFFER',
  'COUPON',
  'CAMPAIGN',
  'NEWSLETTER',
])

/** Classify an in-app notification type. Unknown types are transactional
 *  (care-first: a mislabelled care alert must still reach the patient;
 *  promotional senders must use a marketing type above). */
export function classifyNotificationType(type: string): NotificationCategory {
  const t = (type || '').trim().toUpperCase()
  if (MARKETING_NOTIFICATION_TYPES.has(t)) return 'marketing'
  if (t.startsWith('MARKETING_') || t.startsWith('PROMO_') || t.startsWith('OFFER_')) return 'marketing'
  return 'transactional'
}

export interface PreferenceState {
  marketingOptedOut: boolean
  marketingOptOutAt: string | null
  pushEnabled: boolean
}

export function preferenceState(user: {
  marketingOptOutAt: Date | string | null
  pushNotificationsEnabled: boolean
}): PreferenceState {
  return {
    marketingOptedOut: Boolean(user.marketingOptOutAt),
    marketingOptOutAt: user.marketingOptOutAt
      ? new Date(user.marketingOptOutAt).toISOString()
      : null,
    pushEnabled: user.pushNotificationsEnabled !== false,
  }
}

/**
 * Pure delivery decision. Transactional always delivers (channel switch
 * for push is applied separately by the push sender). Marketing delivers
 * only when not opted out.
 */
export function shouldDeliver(
  category: NotificationCategory,
  prefs: Pick<PreferenceState, 'marketingOptedOut'>,
): boolean {
  if (category === 'transactional') return true
  return !prefs.marketingOptedOut
}

export async function getPreferences(userId: string): Promise<PreferenceState | null> {
  const { db } = await import('@/lib/db')
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { marketingOptOutAt: true, pushNotificationsEnabled: true },
  })
  return user ? preferenceState(user) : null
}

/** Fresh opt-out check by user id. Fail-closed for marketing: unknown
 *  user / DB error = opted out (never send marketing on a guess). */
export async function isMarketingOptedOut(userId: string): Promise<boolean> {
  try {
    const prefs = await getPreferences(userId)
    return prefs ? prefs.marketingOptedOut : true
  } catch {
    return true
  }
}

/** Same check keyed by email (marketing email path). Unknown address =
 *  not a user we may market to, so opted out. */
export async function isMarketingOptedOutByEmail(email: string): Promise<boolean> {
  try {
    const { db } = await import('@/lib/db')
    const user = await db.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { marketingOptOutAt: true },
    })
    return user ? Boolean(user.marketingOptOutAt) : true
  } catch {
    return true
  }
}

export async function setPreferences(
  userId: string,
  patch: { marketingOptedOut?: boolean; pushEnabled?: boolean },
): Promise<PreferenceState> {
  const { db } = await import('@/lib/db')
  const data: { marketingOptOutAt?: Date | null; pushNotificationsEnabled?: boolean } = {}
  if (patch.marketingOptedOut !== undefined) {
    data.marketingOptOutAt = patch.marketingOptedOut ? new Date() : null
  }
  if (patch.pushEnabled !== undefined) {
    data.pushNotificationsEnabled = patch.pushEnabled
  }
  const user = await db.user.update({
    where: { id: userId },
    data,
    select: { marketingOptOutAt: true, pushNotificationsEnabled: true },
  })
  return preferenceState(user)
}

// ---------- signed unsubscribe links (email footer / List-Unsubscribe) ----------
//
// Token = base64url(userId) + '.' + base64url(HMAC-SHA256). Secret from
// UNSUBSCRIBE_SECRET, falling back to JWT_SECRET (already required in
// production). No secret configured = links cannot be minted or verified
// (honest failure, never an unsigned guessable link). Tokens do not
// expire: an unsubscribe link in an old email must keep working; the
// token only ever opts the user OUT of marketing, nothing else.

function unsubscribeSecret(): string {
  return (process.env.UNSUBSCRIBE_SECRET || process.env.JWT_SECRET || '').trim()
}

export function isUnsubscribeConfigured(): boolean {
  return unsubscribeSecret().length >= 16
}

export function createUnsubscribeToken(userId: string): string | null {
  const secret = unsubscribeSecret()
  if (secret.length < 16 || !userId) return null
  const payload = Buffer.from(userId, 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(`unsubscribe:${userId}`).digest('base64url')
  return `${payload}.${sig}`
}

/** Returns the userId for a valid token, else null. Constant-time compare. */
export function verifyUnsubscribeToken(token: string): string | null {
  const secret = unsubscribeSecret()
  if (secret.length < 16 || !token) return null
  const [payload, sig, ...rest] = token.split('.')
  if (!payload || !sig || rest.length) return null
  let userId: string
  try {
    userId = Buffer.from(payload, 'base64url').toString('utf8')
  } catch {
    return null
  }
  if (!userId) return null
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`unsubscribe:${userId}`)
    .digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  return userId
}

/** Absolute unsubscribe URL for email footers, or null when unconfigured. */
export function unsubscribeUrl(userId: string): string | null {
  const token = createUnsubscribeToken(userId)
  const base = (process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/$/, '')
  if (!token || !base) return null
  return `${base}/api/v1/notifications/unsubscribe?token=${encodeURIComponent(token)}`
}
