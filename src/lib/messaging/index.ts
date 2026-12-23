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
//   plus per-language DLT ids `<BASE>_<LANG>` for mr/bn/ta (and
//   optionally hi/en): MSG91_OTP_TEMPLATE_ID_MR,
//   MSG91_TEMPLATE_ORDER_CONFIRMED_BN, ... An mr/bn/ta send with no
//   language-specific id fails closed (resolveSmsTemplateId) instead
//   of silently sending the Hindi/English template. Every send is
//   labelled with requested/resolved language + fellBack in the
//   delivery log and SendResult, so an unsupported-language user
//   who got English is never recorded as served in their language.
//   MSG91_WHATSAPP_NUMBER, WHATSAPP_PROVIDER=msg91|twilio,
//   WHATSAPP_TEMPLATE_<TEMPLATE_NAME> (provider template name / Twilio HX id),
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM

import { normalizeIndianPhone, type NormalizedIndianPhone } from './phone'
import { consumeOtpSmsDailyCap, consumeSmsDailyCap } from '@/lib/otp-cost-cap'
import {
  isMessageTemplateName,
  orderedTemplateVars,
  renderTemplate,
  resolveMessagingLang,
  type MessageTemplateName,
  type MessagingLang,
  type ResolvedMessagingLang,
} from './templates'
import {
  MessagingDeliveryError,
  MessagingNotConfigured,
  msg91SendOtp,
  msg91SendSms,
  msg91SendWhatsApp,
  resolveSmsTemplateId,
  smsMissingEnv,
  twilioSendWhatsApp,
  whatsappMissingEnv,
  whatsappProvider,
  type ProviderResult,
} from './providers'

export { MessagingDeliveryError, MessagingNotConfigured } from './providers'
export { DailyCapExceededError } from '@/lib/otp-cost-cap'
export { normalizeIndianPhone, isValidIndianMobile, phoneLookupVariants } from './phone'
export type { NormalizedIndianPhone } from './phone'
export { MESSAGE_TEMPLATES, MESSAGING_LANGS, isMessagingLang, renderTemplate, resolveMessagingLang, toMessagingLang } from './templates'
export type { MessageTemplateName, MessagingLang } from './templates'

export interface SendResult {
  channel: 'sms' | 'whatsapp'
  provider: string
  status: 'sent'
  /** Masked recipient, safe to log/return. */
  to: string
  providerMessageId?: string
  /** Language actually sent (template copy / provider language code). */
  lang: MessagingLang
  /** Language the caller asked for (null when unknown). */
  requestedLang: string | null
  /** True when the requested language has no template copy and
   *  English was sent instead — callers/logs must not claim the
   *  user was served in their own language. */
  fellBack: boolean
}

/** Outbox replay passes skipOutbox so a replay failure updates the same
 *  queue row instead of enqueueing a duplicate (see notifications/outbox). */
export interface SendOptions {
  skipOutbox?: boolean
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
  lang?: ResolvedMessagingLang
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
          lang: args.lang?.lang || null,
          requestedLang: args.lang?.requested || null,
          fellBack: args.lang?.fellBack || false,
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
  lang: ResolvedMessagingLang,
  fn: () => Promise<ProviderResult>,
  // Durable retry (audit item 60): retryable failures of NON-SECRET sends
  // are queued in NotificationOutbox for backoff replay. OTP sends pass
  // no outbox args — codes are never persisted.
  outbox?: import('@/lib/notifications/outbox').EnqueueArgs & { skipOutbox?: boolean },
): Promise<SendResult> {
  try {
    const r = await fn()
    await logDelivery({ channel, ok: true, phone, provider: r.provider, template, providerMessageId: r.providerMessageId, resourceId, lang })
    return {
      channel, provider: r.provider, status: 'sent', to: phone.masked,
      providerMessageId: r.providerMessageId,
      lang: lang.lang, requestedLang: lang.requested, fellBack: lang.fellBack,
    }
  } catch (err) {
    const code = err instanceof MessagingNotConfigured || err instanceof MessagingDeliveryError ? err.code : 'UNKNOWN'
    await logDelivery({ channel, ok: false, phone, template, resourceId, errorCode: code, lang })
    if (outbox && !outbox.skipOutbox) {
      const { skipOutbox: _skip, ...enqueueArgs } = outbox
      const { enqueueIfRetryable } = await import('@/lib/notifications/outbox')
      await enqueueIfRetryable(enqueueArgs, err)
    }
    throw err
  }
}

/**
 * Templated SMS via MSG91 Flow. `body` is the intended copy (for logs /
 * future providers); Indian DLT rules mean the actual send uses
 * `templateId` (or MSG91_SMS_TEMPLATE_ID) + `vars`.
 */
export async function sendSms(
  args: {
    to: string
    body: string
    templateId?: string
    vars?: Record<string, string | number>
    /** Requested language, for honest fellBack labelling in log/result. */
    lang?: string
  },
  opts: SendOptions = {},
): Promise<SendResult> {
  const phone = requirePhone(args.to)
  await consumeSmsDailyCap()
  return runSend(
    'sms',
    phone,
    args.templateId,
    undefined,
    resolveMessagingLang(args.lang),
    () => msg91SendSms({ phone, templateId: args.templateId, vars: args.vars }),
    {
      channel: 'sms',
      kind: 'sms_template',
      category: 'transactional',
      recipient: args.to,
      payload: { body: args.body, templateId: args.templateId, vars: args.vars },
      skipOutbox: opts.skipOutbox,
    },
  )
}

/** WhatsApp template message via the configured provider (MSG91/Twilio). */
export async function sendWhatsApp(
  args: {
    to: string
    template: MessageTemplateName | string
    vars?: Record<string, string | number>
    lang?: string
  },
  opts: SendOptions = {},
): Promise<SendResult> {
  const phone = requirePhone(args.to)
  const resolved = resolveMessagingLang(args.lang)
  const lang = resolved.lang
  const vars = args.vars || {}
  const ordered = isMessageTemplateName(args.template)
    ? orderedTemplateVars(args.template, vars)
    : Object.values(vars).map(String)
  return runSend(
    'whatsapp',
    phone,
    args.template,
    undefined,
    resolved,
    () =>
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
    {
      channel: 'whatsapp',
      kind: 'whatsapp_template',
      category: 'transactional',
      recipient: args.to,
      payload: { template: args.template, vars: args.vars, lang: args.lang },
      skipOutbox: opts.skipOutbox,
    },
  )
}

/** OTP SMS. Throws MessagingNotConfigured when MSG91 keys are absent.
 *  Transactional: marketing opt-out NEVER blocks OTP. Retry is
 *  in-process only (withRetry) — the code is never written to the
 *  durable outbox. */
export async function sendOtpSms(phoneInput: string, otp: string, lang?: string): Promise<SendResult> {
  const phone = requirePhone(phoneInput)
  // Per-language DLT template id (MSG91_OTP_TEMPLATE_ID_<LANG>);
  // mr/bn/ta without their own registered id fail closed instead of
  // silently sending the Hindi/English base template. Unsupported
  // languages resolve to English and are labelled fellBack.
  const resolved = resolveMessagingLang(lang)
  const template = resolveSmsTemplateId(['MSG91_OTP_TEMPLATE_ID'], resolved.lang)
  if ('missing' in template) throw new MessagingNotConfigured('sms', [template.missing])
  const missing = smsMissingEnv()
  if (missing.length > 0) throw new MessagingNotConfigured('sms', missing)
  // Daily cost cap (audit C-H04) — consumed once here so every OTP
  // caller (login/assisted/patient-link) is capped and provider
  // retries do not double-count.
  await consumeOtpSmsDailyCap(phone.national)
  const { withRetry } = await import('@/lib/notifications/retry')
  return withRetry(() =>
    runSend('sms', phone, 'otp', undefined, resolved, () => msg91SendOtp(phone, otp, template.templateId)),
  )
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
export async function sendOrderStatusMessage(
  args: {
    phone: string
    orderId: string
    status: string
    lang?: string
    pharmacyName?: string
  },
  opts: SendOptions = {},
): Promise<SendResult> {
  const template = ORDER_STATUS_TEMPLATE[args.status.toUpperCase()]
  if (!template) {
    throw new MessagingDeliveryError('whatsapp', 'none', `No message template for order status ${args.status}`)
  }
  const vars = { orderId: args.orderId, pharmacyName: args.pharmacyName || '' }
  const configured = isMessagingConfigured()
  // Queue the order-status intent (not the channel attempt) so replay
  // re-picks WhatsApp-vs-SMS by whatever is configured then.
  const outbox = {
    channel: 'whatsapp' as const,
    kind: 'order_status' as const,
    category: 'transactional' as const,
    recipient: args.phone,
    payload: {
      orderId: args.orderId,
      status: args.status,
      lang: args.lang,
      pharmacyName: args.pharmacyName,
    },
    dedupeKey: `order_status:${args.orderId}:${args.status.toUpperCase()}`,
    skipOutbox: opts.skipOutbox,
  }
  try {
    if (configured.whatsapp) {
      return await sendWhatsApp({ to: args.phone, template, vars, lang: args.lang }, { skipOutbox: true })
    }
    if (configured.sms) {
      // Per-language DLT id: MSG91_TEMPLATE_<TEMPLATE>_<LANG> wins;
      // mr/bn/ta without one fail closed (never silently send the
      // Hindi/English template and call it their language).
      const resolved = resolveMessagingLang(args.lang)
      const resolvedTemplate = resolveSmsTemplateId(
        [`MSG91_TEMPLATE_${template.toUpperCase()}`, 'MSG91_ORDER_TEMPLATE_ID'],
        resolved.lang,
      )
      if ('missing' in resolvedTemplate) {
        throw new MessagingNotConfigured('sms', [resolvedTemplate.missing])
      }
      const phone = requirePhone(args.phone)
      return await runSend('sms', phone, template, args.orderId, resolved, () =>
        msg91SendSms({ phone, templateId: resolvedTemplate.templateId, vars }),
      )
    }
    throw new MessagingNotConfigured('whatsapp', [...whatsappMissingEnv(), ...smsMissingEnv()])
  } catch (err) {
    if (!outbox.skipOutbox) {
      const { skipOutbox: _skip, ...enqueueArgs } = outbox
      const { enqueueIfRetryable } = await import('@/lib/notifications/outbox')
      await enqueueIfRetryable(enqueueArgs, err)
    }
    throw err
  }
}

/**
 * Promotional/marketing message — DPDP-gated. This is the ONLY entry point
 * marketing sends may use: it refuses (throws MARKETING_CONSENT_MISSING)
 * unless the patient has an active MARKETING consent, checked fresh so
 * revocation stops the next send. Transactional care messages (OTP, order
 * status) do not use this path and are not marketing.
 */
export async function sendMarketingMessage(
  args: {
    patientId: string
    phone: string
    template: MessageTemplateName | string
    vars?: Record<string, string | number>
    lang?: string
  },
  opts: SendOptions = {},
): Promise<SendResult> {
  const { canSendMarketing } = await import('@/lib/consent')
  if (!(await canSendMarketing(args.patientId))) {
    throw new MessagingDeliveryError('whatsapp', 'none', 'MARKETING_CONSENT_MISSING')
  }
  // Opt-out (audit item 59) overrides consent: unsubscribe band matlab band.
  const { db } = await import('@/lib/db')
  const patient = await db.patient.findUnique({
    where: { id: args.patientId },
    select: { userId: true },
  })
  const { isMarketingOptedOut } = await import('@/lib/notifications/preferences')
  if (!patient || (await isMarketingOptedOut(patient.userId))) {
    throw new MessagingDeliveryError('whatsapp', 'none', 'MARKETING_OPTED_OUT')
  }
  try {
    return await sendWhatsApp(
      { to: args.phone, template: args.template, vars: args.vars, lang: args.lang },
      { skipOutbox: true },
    )
  } catch (err) {
    if (!opts.skipOutbox) {
      const { enqueueIfRetryable } = await import('@/lib/notifications/outbox')
      await enqueueIfRetryable(
        {
          channel: 'whatsapp',
          kind: 'marketing_whatsapp',
          category: 'marketing',
          userId: patient.userId,
          recipient: args.phone,
          payload: {
            patientId: args.patientId,
            template: args.template,
            vars: args.vars,
            lang: args.lang,
          },
        },
        err,
      )
    }
    throw err
  }
}
