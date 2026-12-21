// Server-side FCM push send (audit item 60 — pehle sirf token collect
// hota tha, bhejne wala code hi nahi tha).
//
// FCM HTTP v1 with a Firebase service account, no new dependency:
// RS256 JWT (node:crypto) -> Google OAuth2 token -> fcm.googleapis.com.
// Env: FCM_SERVICE_ACCOUNT_JSON (full service-account JSON, secret
// manager only) or FIREBASE_SERVICE_ACCOUNT_JSON. Project id comes from
// the JSON (FCM_PROJECT_ID overrides).
//
// HONEST DISABLED STATE: bina keys ke sendPush kabhi fake "sent" nahi
// bolta — { status: 'disabled' } return + ek log line. Callers in-app
// notification par bharosa rakhein; push best-effort hai.

import crypto from 'crypto'
import { log } from '@/lib/logger'
import {
  classifyNotificationType,
  shouldDeliver,
  type NotificationCategory,
} from './preferences'

export interface PushMessage {
  title: string
  body: string
  data?: Record<string, string>
}

export type PushResult =
  | { status: 'sent'; providerMessageId?: string }
  | { status: 'disabled'; reason: 'not_configured' }
  | { status: 'skipped'; reason: 'no_token' | 'push_disabled' | 'marketing_opted_out' }
  | { status: 'failed'; error: string; retryable: boolean; tokenInvalid?: boolean }

interface ServiceAccount {
  client_email: string
  private_key: string
  project_id?: string
}

function serviceAccount(): ServiceAccount | null {
  const raw = (process.env.FCM_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed?.client_email || !parsed?.private_key) return null
    return parsed as ServiceAccount
  } catch {
    return null
  }
}

export function isPushConfigured(): boolean {
  return serviceAccount() !== null
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

/** RS256 service-account JWT for the FCM OAuth2 scope. Exported for tests. */
export function buildServiceAccountJwt(sa: ServiceAccount, nowSec: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  )
  const signer = crypto.createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  const signature = signer.sign(sa.private_key).toString('base64url')
  return `${header}.${claims}.${signature}`
}

let cachedToken: { value: string; expiresAtMs: number } | null = null

async function accessToken(sa: ServiceAccount, fetchFn: typeof fetch): Promise<string> {
  if (cachedToken && cachedToken.expiresAtMs > Date.now() + 60_000) return cachedToken.value
  const jwt = buildServiceAccountJwt(sa, Math.floor(Date.now() / 1000))
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`FCM auth failed (HTTP ${res.status})`)
  const data: any = await res.json().catch(() => ({}))
  if (!data?.access_token) throw new Error('FCM auth returned no access token')
  cachedToken = {
    value: data.access_token,
    expiresAtMs: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  }
  return cachedToken.value
}

/** Test hook: drop the cached OAuth token between env changes. */
export function resetPushTokenCache(): void {
  cachedToken = null
}

/**
 * Send one push to a device token. Never throws: every outcome is a
 * PushResult so callers cannot accidentally claim success.
 */
export async function sendPush(
  deviceToken: string,
  msg: PushMessage,
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  const sa = serviceAccount()
  if (!sa) {
    log.warn({ msg: 'push disabled: FCM service account not configured', channel: 'push' })
    return { status: 'disabled', reason: 'not_configured' }
  }
  if (!deviceToken) return { status: 'skipped', reason: 'no_token' }
  const projectId = (process.env.FCM_PROJECT_ID || sa.project_id || '').trim()
  if (!projectId) {
    log.warn({ msg: 'push disabled: FCM project id missing', channel: 'push' })
    return { status: 'disabled', reason: 'not_configured' }
  }
  try {
    const token = await accessToken(sa, fetchFn)
    const res = await fetchFn(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: deviceToken,
            notification: { title: msg.title, body: msg.body },
            ...(msg.data ? { data: msg.data } : {}),
          },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    )
    const data: any = await res.json().catch(() => ({}))
    if (res.ok) return { status: 'sent', providerMessageId: data?.name }
    const fcmStatus = data?.error?.status || ''
    const tokenInvalid =
      fcmStatus === 'UNREGISTERED' ||
      fcmStatus === 'INVALID_ARGUMENT' ||
      res.status === 404
    return {
      status: 'failed',
      error: `FCM rejected push (HTTP ${res.status}${fcmStatus ? ` ${fcmStatus}` : ''})`,
      retryable: res.status === 429 || res.status >= 500,
      tokenInvalid,
    }
  } catch (err) {
    return {
      status: 'failed',
      error: err instanceof Error ? err.message : 'FCM request failed (network/timeout)',
      retryable: true,
    }
  }
}

/**
 * Push to a user by id: reads User.fcmToken, honours the push switch and
 * marketing opt-out, clears a dead token so we stop pushing into void.
 * Transactional categories ignore marketing opt-out (OTP/order barkarar)
 * but still honour the push channel switch.
 */
export async function sendPushToUser(
  userId: string,
  msg: PushMessage & { type?: string; category?: NotificationCategory },
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  if (!isPushConfigured()) {
    log.warn({ msg: 'push disabled: FCM service account not configured', channel: 'push', userId })
    return { status: 'disabled', reason: 'not_configured' }
  }
  const { db } = await import('@/lib/db')
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { fcmToken: true, marketingOptOutAt: true, pushNotificationsEnabled: true },
  })
  if (!user?.fcmToken) return { status: 'skipped', reason: 'no_token' }
  const prefs = {
    marketingOptedOut: Boolean(user.marketingOptOutAt),
    pushEnabled: user.pushNotificationsEnabled !== false,
  }
  if (!prefs.pushEnabled) return { status: 'skipped', reason: 'push_disabled' }
  const category = msg.category ?? classifyNotificationType(msg.type || '')
  if (!shouldDeliver(category, prefs)) return { status: 'skipped', reason: 'marketing_opted_out' }

  const result = await sendPush(user.fcmToken, msg, fetchFn)
  if (result.status === 'failed' && result.tokenInvalid) {
    await db.user
      .update({ where: { id: userId }, data: { fcmToken: null } })
      .catch(() => undefined)
  }
  return result
}
