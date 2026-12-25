// Daily OTP/SMS cost caps (audit C-H04: per-minute limits alone let a
// patient attacker burn SMS budget all day). Three buckets, IST day:
//   per recipient   OTP_DAILY_LIMIT_PER_ACCOUNT  default 10/day
//   per IP          OTP_DAILY_LIMIT_PER_IP       default 50/day
//   global OTP SMS  OTP_SMS_DAILY_GLOBAL_LIMIT   default 5000/day
//   global OTP email OTP_EMAIL_DAILY_GLOBAL_LIMIT default 5000/day
//   global SMS      SMS_DAILY_GLOBAL_LIMIT       default 0 = disabled
//     (transactional order/lab SMS; set it to cap total MSG91 spend —
//     when hit, sends fail honestly and the outbox retries next day)
// A limit of 0 disables that bucket. Counters use the shared rate
// limiter (Redis when configured, in-memory single-instance otherwise)
// with failClosed=true: if Redis is configured-but-down, OTP sends are
// denied rather than uncapped. Recipient keys are SHA-256 hashed — no
// phone/email in Redis or memory keys. Attempts are counted (a send
// that later fails at the provider still consumed the attempt); that
// is the conservative direction for a cost cap.

import { createHash } from 'node:crypto'
import { rateLimitAsync } from '@/lib/rate-limit'

export class DailyCapExceededError extends Error {
  readonly code = 'OTP_DAILY_CAP_EXCEEDED'
  readonly scope: 'account' | 'ip' | 'global'
  readonly retryAfterSec: number
  constructor(scope: 'account' | 'ip' | 'global', retryAfterSec: number) {
    super('Daily OTP limit reached. Please try again tomorrow or ask your pharmacy for help.')
    this.name = 'DailyCapExceededError'
    this.scope = scope
    this.retryAfterSec = retryAfterSec
  }
}

function envLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback
}

export function otpDailyCaps(): {
  perAccount: number
  perIp: number
  globalOtpSms: number
  globalOtpEmail: number
  globalSms: number
} {
  return {
    perAccount: envLimit('OTP_DAILY_LIMIT_PER_ACCOUNT', 10),
    perIp: envLimit('OTP_DAILY_LIMIT_PER_IP', 50),
    globalOtpSms: envLimit('OTP_SMS_DAILY_GLOBAL_LIMIT', 5000),
    globalOtpEmail: envLimit('OTP_EMAIL_DAILY_GLOBAL_LIMIT', 5000),
    globalSms: envLimit('SMS_DAILY_GLOBAL_LIMIT', 0),
  }
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000

/** IST calendar-day key + seconds until IST midnight. */
export function istDayWindow(now: Date = new Date()): { dayKey: string; ttlSec: number } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS)
  const dayKey = ist.toISOString().slice(0, 10)
  const nextMidnightIstMs =
    Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1) - IST_OFFSET_MS
  return { dayKey, ttlSec: Math.max(60, Math.ceil((nextMidnightIstMs - now.getTime()) / 1000)) }
}

function hashId(identifier: string): string {
  return createHash('sha256').update(identifier.trim().toLowerCase()).digest('hex').slice(0, 24)
}

async function consume(
  key: string,
  limit: number,
  scope: 'account' | 'ip' | 'global',
  now?: Date,
): Promise<void> {
  if (limit <= 0) return
  const { dayKey, ttlSec } = istDayWindow(now)
  const decision = await rateLimitAsync(`otp-daily:${dayKey}:${key}`, limit, ttlSec, {
    failClosed: true,
    now: now?.getTime(),
  })
  if (!decision.allowed) throw new DailyCapExceededError(scope, decision.resetInSec)
}

/**
 * Consume one OTP send against per-recipient + global caps. Called by
 * the messaging facade so EVERY OTP SMS path (login, assisted,
 * patient-link) is capped, not just /auth/send-otp.
 */
export async function consumeOtpSmsDailyCap(
  recipientNational: string,
  opts: { now?: Date } = {},
): Promise<void> {
  const caps = otpDailyCaps()
  await consume(`acct:${hashId(recipientNational)}`, caps.perAccount, 'account', opts.now)
  await consume('global:otp-sms', caps.globalOtpSms, 'global', opts.now)
}

/** Per-IP daily OTP cap (route-level; the facade has no IP). */
export async function consumeOtpIpDailyCap(ip: string, opts: { now?: Date } = {}): Promise<void> {
  await consume(`ip:${hashId(ip)}`, otpDailyCaps().perIp, 'ip', opts.now)
}

/**
 * Email-OTP daily caps: per-recipient bucket (shared with SMS OTP)
 * plus a global email bucket, so rotating fresh addresses cannot burn
 * the email provider budget either. Every email-OTP send path
 * (send-otp, register confirmation) must consume this first.
 */
export async function consumeOtpEmailDailyCap(
  email: string,
  opts: { now?: Date } = {},
): Promise<void> {
  const caps = otpDailyCaps()
  await consume(`acct:${hashId(email)}`, caps.perAccount, 'account', opts.now)
  await consume('global:otp-email', caps.globalOtpEmail, 'global', opts.now)
}

/** Global transactional-SMS cap (disabled unless SMS_DAILY_GLOBAL_LIMIT set). */
export async function consumeSmsDailyCap(opts: { now?: Date } = {}): Promise<void> {
  await consume('global:sms', otpDailyCaps().globalSms, 'global', opts.now)
}
