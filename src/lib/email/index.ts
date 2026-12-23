import { log } from '@/lib/logger'
// Own email sender: Resend primary -> Brevo fallback -> own SMTP last
// resort (nodemailer, e.g. nirvyatech.in mailbox / Gmail app-password).
// NOTE: Render free blocks outbound SMTP ports 25/465/587, so the SMTP
// leg only works where those ports are open (paid host / own server);
// the code is ready regardless and fails closed where blocked.
// Papa's setup: mail goes from noreply@nirvyatech.in (EMAIL_FROM) so the
// code email arrives under the app's own name. Resend free = 100/day,
// Brevo free = 300/day backup — when Resend fails or hits its limit,
// Brevo sends instead, so OTP mail never stops.
//
// FAIL-CLOSED: with neither RESEND_API_KEY nor BREVO_API_KEY set, every
// send throws EmailNotConfigured and NOTHING is claimed sent. Callers
// must show an honest error (or the anti-enumeration generic response).
// Email bodies (which may contain OTP codes / reset links) are NEVER
// logged; only provider + status + masked recipient.
//
// Env (names only): RESEND_API_KEY, BREVO_API_KEY,
// EMAIL_FROM (default "Swasth <noreply@nirvyatech.in>"),
// SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS

export class EmailNotConfigured extends Error {
  constructor() {
    super('Email delivery is not configured')
    this.name = 'EmailNotConfigured'
  }
}

export class EmailDeliveryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EmailDeliveryError'
  }
}

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
  /** Extra headers (e.g. List-Unsubscribe on marketing mail). */
  headers?: Record<string, string>
}

export interface EmailSendResult {
  provider: 'resend' | 'brevo' | 'smtp'
  status: 'sent'
  /** Masked recipient, safe to log/return. */
  to: string
  providerMessageId?: string
}

type FetchFn = typeof fetch

const DEFAULT_FROM = 'Swasth <noreply@nirvyatech.in>'

export function emailFrom(): string {
  return (process.env.EMAIL_FROM || '').trim() || DEFAULT_FROM
}

export function isEmailConfigured(): { resend: boolean; brevo: boolean; smtp: boolean; any: boolean } {
  const resend = !!(process.env.RESEND_API_KEY || '').trim()
  const brevo = !!(process.env.BREVO_API_KEY || '').trim()
  const smtp = !!((process.env.SMTP_HOST || '').trim() && (process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim())
  return { resend, brevo, smtp, any: resend || brevo || smtp }
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return '***'
  return `${(local || '').slice(0, 2)}***@${domain}`
}

/** Parse "Name <addr@x>" or bare address into { name?, email }. */
export function parseFrom(from: string): { name?: string; email: string } {
  const m = from.match(/^\s*(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/)
  if (m) return { name: m[1] || undefined, email: m[2] }
  return { email: from.trim() }
}

async function sendViaResend(msg: EmailMessage, fetchFn: FetchFn): Promise<EmailSendResult> {
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: emailFrom(), to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, ...(msg.headers ? { headers: msg.headers } : {}) }),
  })
  if (!res.ok) throw new EmailDeliveryError(`Resend rejected send (HTTP ${res.status})`)
  const data: any = await res.json().catch(() => ({}))
  return { provider: 'resend', status: 'sent', to: maskEmail(msg.to), providerMessageId: data?.id }
}

async function sendViaBrevo(msg: EmailMessage, fetchFn: FetchFn): Promise<EmailSendResult> {
  const sender = parseFrom(emailFrom())
  const res = await fetchFn('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY as string,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      sender,
      to: [{ email: msg.to }],
      subject: msg.subject,
      htmlContent: msg.html,
      textContent: msg.text,
      ...(msg.headers ? { headers: msg.headers } : {}),
    }),
  })
  if (!res.ok) throw new EmailDeliveryError(`Brevo rejected send (HTTP ${res.status})`)
  const data: any = await res.json().catch(() => ({}))
  return { provider: 'brevo', status: 'sent', to: maskEmail(msg.to), providerMessageId: data?.messageId }
}

export interface SmtpTransportLike {
  sendMail(opts: { from: string; to: string; subject: string; html: string; text: string; headers?: Record<string, string> }): Promise<{ messageId?: string }>
}

async function sendViaSmtp(msg: EmailMessage, transport?: SmtpTransportLike): Promise<EmailSendResult> {
  let t = transport
  if (!t) {
    const nodemailer = (await import('nodemailer')).default
    const port = Number(process.env.SMTP_PORT || 587)
    t = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    }) as unknown as SmtpTransportLike
  }
  const info = await t.sendMail({ from: emailFrom(), to: msg.to, subject: msg.subject, html: msg.html, text: msg.text, ...(msg.headers ? { headers: msg.headers } : {}) })
  return { provider: 'smtp', status: 'sent', to: maskEmail(msg.to), providerMessageId: info?.messageId }
}

/**
 * Send via Resend; on ANY failure (limit, outage, rejection) fall back
 * to Brevo, then to own SMTP. Throws EmailNotConfigured when nothing is
 * configured, EmailDeliveryError when every configured provider failed.
 * Never logs the message body.
 */
export async function sendEmail(
  msg: EmailMessage,
  fetchFn: FetchFn = fetch,
  smtpTransport?: SmtpTransportLike,
): Promise<EmailSendResult> {
  const cfg = isEmailConfigured()
  if (!cfg.any) throw new EmailNotConfigured()

  let lastError: unknown = null
  if (cfg.resend) {
    try {
      return await sendViaResend(msg, fetchFn)
    } catch (err) {
      lastError = err
      log.error({ msg: `[email] Resend failed for ${maskEmail(msg.to)}: ${err instanceof Error ? err.message : 'unknown'}${cfg.brevo || cfg.smtp ? ' — falling back' : ''}` })
    }
  }
  if (cfg.brevo) {
    try {
      return await sendViaBrevo(msg, fetchFn)
    } catch (err) {
      lastError = err
      log.error({ msg: `[email] Brevo failed for ${maskEmail(msg.to)}: ${err instanceof Error ? err.message : 'unknown'}${cfg.smtp ? ' — falling back to own SMTP' : ''}` })
    }
  }
  if (cfg.smtp) {
    try {
      return await sendViaSmtp(msg, smtpTransport)
    } catch (err) {
      lastError = err instanceof EmailDeliveryError ? err : new EmailDeliveryError(`SMTP send failed: ${err instanceof Error ? err.message : 'unknown'}`)
      log.error({ msg: `[email] SMTP failed for ${maskEmail(msg.to)}: ${err instanceof Error ? err.message : 'unknown'}` })
    }
  }
  throw lastError instanceof EmailDeliveryError
    ? lastError
    : new EmailDeliveryError('Email delivery failed')
}

/**
 * Transactional email with short in-process retry (OTP/reset): provider
 * chain fallback already happens inside sendEmail; this retries the
 * whole chain on retryable failures. Bodies carry secrets, so these
 * sends are NEVER written to the durable outbox.
 */
export async function sendEmailWithRetry(
  msg: EmailMessage,
  fetchFn: FetchFn = fetch,
  smtpTransport?: SmtpTransportLike,
): Promise<EmailSendResult> {
  const { withRetry } = await import('@/lib/notifications/retry')
  return withRetry(() => sendEmail(msg, fetchFn, smtpTransport))
}

/**
 * Marketing email — the ONLY entry point promotional mail may use
 * (audit item 59). Refuses when the recipient has opted out (or is not
 * a known user), attaches List-Unsubscribe one-click headers when the
 * unsubscribe link can be minted, and queues retryable failures in the
 * durable outbox (marketing bodies carry no secrets). Transactional
 * OTP/reset mail does NOT use this path and is never opt-out-blocked.
 */
export async function sendMarketingEmail(
  msg: EmailMessage & { userId?: string },
  opts: { skipOutbox?: boolean } = {},
  fetchFn: FetchFn = fetch,
  smtpTransport?: SmtpTransportLike,
): Promise<EmailSendResult> {
  const prefs = await import('@/lib/notifications/preferences')
  const optedOut = msg.userId
    ? await prefs.isMarketingOptedOut(msg.userId)
    : await prefs.isMarketingOptedOutByEmail(msg.to)
  if (optedOut) throw new EmailDeliveryError('MARKETING_OPTED_OUT')

  let userId = msg.userId
  if (!userId) {
    try {
      const { db } = await import('@/lib/db')
      const user = await db.user.findUnique({
        where: { email: msg.to.trim().toLowerCase() },
        select: { id: true },
      })
      userId = user?.id
    } catch {
      // Link minting is best-effort; the opt-out check above already ran.
    }
  }
  const link = userId ? prefs.unsubscribeUrl(userId) : null
  const headers = {
    ...(msg.headers || {}),
    ...(link
      ? {
          'List-Unsubscribe': `<${link}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        }
      : {}),
  }
  try {
    return await sendEmail({ ...msg, headers }, fetchFn, smtpTransport)
  } catch (err) {
    if (!opts.skipOutbox) {
      const { enqueueIfRetryable } = await import('@/lib/notifications/outbox')
      await enqueueIfRetryable(
        {
          channel: 'email',
          kind: 'marketing_email',
          category: 'marketing',
          userId: userId ?? null,
          recipient: msg.to,
          payload: { subject: msg.subject, html: msg.html, text: msg.text },
        },
        err,
      )
    }
    throw err
  }
}

export { otpEmail, resetLinkEmail, type EmailOtpPurpose } from './templates'
