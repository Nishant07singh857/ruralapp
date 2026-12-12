// Messaging facade: SMS (MSG91) + WhatsApp (MSG91 or Twilio).
//
// FAIL-CLOSED: with no provider keys configured, every send throws
// MessagingNotConfigured and NOTHING is sent or claimed sent. Callers
// (auth OTP, order updates) must show an honest user-safe error.
//
// Delivery log choice: AuditLog (action MESSAGING_<CHANNEL>_<SENT|FAILED>,
// resourceType 'Messaging'). Notification was rejected: it requires a
// userId and renders in the user's in-app inbox — wrong for OTPs and for
// numbers with no account yet. AuditLog metadata holds only channel,
// provider, template name, masked phone (last 4) and provider message id.
// OTPs and message bodies are NEVER logged. Logging is best-effort: a log
// failure never turns a delivered message into an error (or vice versa).
//
// Env (names only; values live in the secret manager — see .env.example):
//   MSG91_AUTH_KEY, MSG91_SENDER_ID, MSG91_OTP_TEMPLATE_ID,
//   MSG91_SMS_TEMPLATE_ID, MSG91_TEMPLATE_ORDER_CONFIRMED,
//   MSG91_TEMPLATE_ORDER_OUT_FOR_DELIVERY, MSG91_TEMPLATE_ORDER_DELIVERED,
//   MSG91_WHATSAPP_NUMBER, WHATSAPP_PROVIDER=msg91|twilio,
//   WHATSAPP_TEMPLATE_<TEMPLATE_NAME> (provider template name / Twilio HX id),
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM

import { normalizeIndianPhone, type NormalizedIndianPhone } from './phone'
import {
  isMessageTemplateName,
  orderedTemplateVars,
  renderTemplate,
  toMessagingLang,
  type MessageTemplateName,
} from './templates'
import {
  MessagingDeliveryError,
  MessagingNotConfigured,
  msg91SendOtp,
  msg91SendSms,
  msg91SendWhatsApp,
  smsMissingEnv,
  twilioSendWhatsApp,
  whatsappMissingEnv,
  whatsappProvider,
  type ProviderResult,
} from './providers'

export { MessagingDeliveryError, MessagingNotConfigured } from './providers'
export { normalizeIndianPhone, isValidIndianMobile, phoneLookupVariants } from './phone'
export type { NormalizedIndianPhone } from './phone'
export { MESSAGE_TEMPLATES, renderTemplate, toMessagingLang } from './templates'
export type { MessageTemplateName, MessagingLang } from './templates'

export interface SendResult {
  channel: 'sms' | 'whatsapp'
  provider: string
  status: 'sent'
  /** Masked recipient, safe to log/return. */
  to: string
  providerMessageId?: string
}

export function isMessagingConfigured(): { sms: boolean; whatsapp: boolean } {
  return { sms: smsMissingEnv().length === 0, whatsapp: whatsappMissingEnv().length === 0 }
}

function requirePhone(to: string): NormalizedIndianPhone {
  const phone = normalizeIndianPhone(to)
  if (!phone) throw new MessagingDeliveryError('sms', 'none', 'Invalid Indian mobile number')
  return phone
}

async function logDelivery(args: {
  channel: 'sms' | 'whatsapp'
  ok: boolean
  phone: NormalizedIndianPhone
  provider?: string
  template?: string
  providerMessageId?: string
  resourceId?: string
  errorCode?: string
}): Promise<void> {
  try {
    // Lazy import: keeps this module importable (and the fail-closed
    // config check usable) even where the Prisma client is unavailable.
    const { db } = await import('@/lib/db')
    await db.auditLog.create({
      data: {
        actorId: null,
        actorRole: 'SYSTEM',
        action: `MESSAGING_${args.channel.toUpperCase()}_${args.ok ? 'SENT' : 'FAILED'}`,
        resourceType: 'Messaging',
        resourceId: args.resourceId || null,
        metadata: JSON.stringify({
          channel: args.channel,
          provider: args.provider || null,
          template: args.template || null,
          phone: args.phone.masked,
          providerMessageId: args.providerMessageId || null,
          errorCode: args.errorCode || null,
        }),
      },
    })
  } catch {
    // Best-effort only; never mask the real send result.
  }
}

async function runSend(
  channel: 'sms' | 'whatsapp',
  phone: NormalizedIndianPhone,
  template: string | undefined,
  resourceId: string | undefined,
  fn: () => Promise<ProviderResult>,
): Promise<SendResult> {
  try {
    const r = await fn()
    await logDelivery({ channel, ok: true, phone, provider: r.provider, template, providerMessageId: r.providerMessageId, resourceId })
    return { channel, provider: r.provider, status: 'sent', to: phone.masked, providerMessageId: r.providerMessageId }
  } catch (err) {
    const code = err instanceof MessagingNotConfigured || err instanceof MessagingDeliveryError ? err.code : 'UNKNOWN'
    await logDelivery({ channel, ok: false, phone, template, resourceId, errorCode: code })
    throw err
  }
}

/**
 * Templated SMS via MSG91 Flow. `body` is the intended copy (for logs /
 * future providers); Indian DLT rules mean the actual send uses
 * `templateId` (or MSG91_SMS_TEMPLATE_ID) + `vars`.
 */
export async function sendSms(args: {
  to: string
  body: string
  templateId?: string
  vars?: Record<string, string | number>
}): Promise<SendResult> {
  const phone = requirePhone(args.to)
  return runSend('sms', phone, args.templateId, undefined, () =>
    msg91SendSms({ phone, templateId: args.templateId, vars: args.vars }),
  )
}

/** WhatsApp template message via the configured provider (MSG91/Twilio). */
export async function sendWhatsApp(args: {
  to: string
  template: MessageTemplateName | string
  vars?: Record<string, string | number>
  lang?: string
}): Promise<SendResult> {
  const phone = requirePhone(args.to)
  const lang = toMessagingLang(args.lang)
  const vars = args.vars || {}
  const ordered = isMessageTemplateName(args.template)
    ? orderedTemplateVars(args.template, vars)
    : Object.values(vars).map(String)
  return runSend('whatsapp', phone, args.template, undefined, () =>
    whatsappProvider() === 'twilio'
      ? twilioSendWhatsApp({
          phone,
          template: args.template,
          orderedVars: ordered,
          fallbackBody: isMessageTemplateName(args.template)
            ? renderTemplate(args.template, lang, vars)
            : undefined,
        })
      : msg91SendWhatsApp({ phone, template: args.template, orderedVars: ordered, lang }),
  )
}

/** OTP SMS. Throws MessagingNotConfigured when MSG91 keys are absent. */
export async function sendOtpSms(phoneInput: string, otp: string, lang?: string): Promise<SendResult> {
  const phone = requirePhone(phoneInput)
  // `lang` selects the DLT template copy to register; MSG91 OTP API sends
  // the single registered template (MSG91_OTP_TEMPLATE_ID). Register the
  // Hindi copy by default; a second template id can be added per-language
  // later without changing this signature.
  void toMessagingLang(lang)
  return runSend('sms', phone, 'otp', undefined, () => msg91SendOtp(phone, otp))
}

const ORDER_STATUS_TEMPLATE: Record<string, MessageTemplateName> = {
  CONFIRMED: 'order_confirmed',
  ORDER_CONFIRMED: 'order_confirmed',
  OUT_FOR_DELIVERY: 'order_out_for_delivery',
  DELIVERED: 'order_delivered',
}

/**
 * Order status update: WhatsApp template if WhatsApp is configured,
 * otherwise templated SMS (MSG91_TEMPLATE_ORDER_* / MSG91_ORDER_TEMPLATE_ID).
 * Throws MessagingNotConfigured when neither channel is configured —
 * callers must not tell the patient a message was sent in that case.
 */
export async function sendOrderStatusMessage(args: {
  phone: string
  orderId: string
  status: string
  lang?: string
  pharmacyName?: string
}): Promise<SendResult> {
  const template = ORDER_STATUS_TEMPLATE[args.status.toUpperCase()]
  if (!template) {
    throw new MessagingDeliveryError('whatsapp', 'none', `No message template for order status ${args.status}`)
  }
  const vars = { orderId: args.orderId, pharmacyName: args.pharmacyName || '' }
  const configured = isMessagingConfigured()
  if (configured.whatsapp) {
    return sendWhatsApp({ to: args.phone, template, vars, lang: args.lang })
  }
  if (configured.sms) {
    const envName = `MSG91_TEMPLATE_${template.toUpperCase()}`
    const templateId = (process.env[envName] || process.env.MSG91_ORDER_TEMPLATE_ID || '').trim()
    if (!templateId) throw new MessagingNotConfigured('sms', [envName])
    const phone = requirePhone(args.phone)
    return runSend('sms', phone, template, args.orderId, () =>
      msg91SendSms({ phone, templateId, vars }),
    )
  }
  throw new MessagingNotConfigured('whatsapp', [...whatsappMissingEnv(), ...smsMissingEnv()])
}

/**
 * Promotional/marketing message — DPDP-gated. This is the ONLY entry point
 * marketing sends may use: it refuses (throws MARKETING_CONSENT_MISSING)
 * unless the patient has an active MARKETING consent, checked fresh so
 * revocation stops the next send. Transactional care messages (OTP, order
 * status) do not use this path and are not marketing.
 */
export async function sendMarketingMessage(args: {
  patientId: string
  phone: string
  template: MessageTemplateName | string
  vars?: Record<string, string | number>
  lang?: string
}): Promise<SendResult> {
  const { canSendMarketing } = await import('@/lib/consent')
  if (!(await canSendMarketing(args.patientId))) {
    throw new MessagingDeliveryError('whatsapp', 'none', 'MARKETING_CONSENT_MISSING')
  }
  return sendWhatsApp({ to: args.phone, template: args.template, vars: args.vars, lang: args.lang })
}
