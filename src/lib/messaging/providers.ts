// Provider HTTP calls (MSG91 SMS/OTP/WhatsApp, Twilio WhatsApp) via fetch.
// No SDK dependency. Server-only: reads secrets from env, never logs them,
// never logs message bodies or OTPs.
//
// FAIL-CLOSED CONTRACT: when the env keys for a channel are absent these
// functions throw MessagingNotConfigured BEFORE any network call. They
// never pretend a message was sent. Callers must surface a user-safe error.

import type { NormalizedIndianPhone } from './phone'
import type { MessagingLang } from './templates'

export class MessagingNotConfigured extends Error {
  readonly code = 'MESSAGING_NOT_CONFIGURED'
  constructor(
    readonly channel: 'sms' | 'whatsapp',
    readonly missing: string[],
  ) {
    super(`${channel} messaging is not configured (missing: ${missing.join(', ')})`)
    this.name = 'MessagingNotConfigured'
  }
}

export class MessagingDeliveryError extends Error {
  readonly code = 'MESSAGING_DELIVERY_FAILED'
  constructor(
    readonly channel: 'sms' | 'whatsapp',
    readonly provider: string,
    message: string,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'MessagingDeliveryError'
  }
}

export interface ProviderResult {
  provider: string
  providerMessageId?: string
}

const TIMEOUT_MS = 10_000

function env(name: string): string {
  return (process.env[name] || '').trim()
}

async function postJson(
  channel: 'sms' | 'whatsapp',
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new MessagingDeliveryError(channel, provider, `${provider} request failed (network/timeout)`)
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    throw new MessagingDeliveryError(channel, provider, `${provider} rejected the message (HTTP ${res.status})`, res.status)
  }
  return json
}

// ---------- configuration checks (names only, never values) ----------

export function smsMissingEnv(): string[] {
  const missing: string[] = []
  if (!env('MSG91_AUTH_KEY')) missing.push('MSG91_AUTH_KEY')
  if (!env('MSG91_SENDER_ID')) missing.push('MSG91_SENDER_ID')
  if (!env('MSG91_OTP_TEMPLATE_ID') && !env('MSG91_SMS_TEMPLATE_ID')) {
    missing.push('MSG91_OTP_TEMPLATE_ID')
  }
  return missing
}

export type WhatsAppProvider = 'msg91' | 'twilio'

export function whatsappProvider(): WhatsAppProvider {
  const explicit = env('WHATSAPP_PROVIDER').toLowerCase()
  if (explicit === 'twilio' || explicit === 'msg91') return explicit
  // Default: MSG91 (same vendor as SMS) unless only Twilio keys exist.
  if (!env('MSG91_WHATSAPP_NUMBER') && env('TWILIO_ACCOUNT_SID')) return 'twilio'
  return 'msg91'
}

export function whatsappMissingEnv(): string[] {
  if (whatsappProvider() === 'twilio') {
    return ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'].filter((n) => !env(n))
  }
  const missing: string[] = []
  if (!env('MSG91_AUTH_KEY')) missing.push('MSG91_AUTH_KEY')
  if (!env('MSG91_WHATSAPP_NUMBER')) missing.push('MSG91_WHATSAPP_NUMBER')
  return missing
}

// ---------- MSG91 SMS / OTP ----------

/**
 * Per-language DLT template id resolution (audit P2 honesty).
 * DLT templates are registered per language, so a Marathi/Bengali/
 * Tamil send must use that language's registered template id —
 * silently reusing the Hindi/English base template while labelling
 * the send mr/bn/ta would be a false claim. Resolution:
 *   1. `<BASE>_<LANG>` (e.g. MSG91_OTP_TEMPLATE_ID_MR,
 *      MSG91_TEMPLATE_ORDER_CONFIRMED_BN) — always wins.
 *   2. For hi/en only, the base env names in order (the original
 *      registered copies; existing deployments keep working).
 *   3. For mr/bn/ta with no language-specific id: FAIL CLOSED —
 *      returns the missing env name, caller throws
 *      MessagingNotConfigured before any network call.
 */
export function resolveSmsTemplateId(
  baseEnvNames: string[],
  lang: MessagingLang,
): { templateId: string; envName: string } | { missing: string } {
  const langEnv = `${baseEnvNames[0]}_${lang.toUpperCase()}`
  if (env(langEnv)) return { templateId: env(langEnv), envName: langEnv }
  if (lang === 'hi' || lang === 'en') {
    for (const name of baseEnvNames) {
      if (env(name)) return { templateId: env(name), envName: name }
    }
    return { missing: baseEnvNames[0] }
  }
  return { missing: langEnv }
}

/**
 * Send an OTP SMS via MSG91's OTP API. The DLT template (per-language
 * id resolved by resolveSmsTemplateId, base MSG91_OTP_TEMPLATE_ID)
 * must contain one variable for the code (see templates.ts `otp`
 * copy to register per language).
 */
export async function msg91SendOtp(
  phone: NormalizedIndianPhone,
  otp: string,
  templateId?: string,
): Promise<ProviderResult> {
  const resolvedTemplateId = templateId || env('MSG91_OTP_TEMPLATE_ID')
  const missing: string[] = []
  if (!env('MSG91_AUTH_KEY')) missing.push('MSG91_AUTH_KEY')
  if (!resolvedTemplateId) missing.push('MSG91_OTP_TEMPLATE_ID')
  if (missing.length) throw new MessagingNotConfigured('sms', missing)
  const json = await postJson('sms', 'msg91', 'https://control.msg91.com/api/v5/otp', {}, {
    template_id: resolvedTemplateId,
    mobile: phone.withCountryCode,
    authkey: env('MSG91_AUTH_KEY'),
    otp,
  })
  if (json?.type !== 'success') {
    throw new MessagingDeliveryError('sms', 'msg91', 'MSG91 did not accept the OTP message')
  }
  return { provider: 'msg91', providerMessageId: typeof json.message === 'string' ? json.message : undefined }
}

/**
 * Send a templated SMS via MSG91 Flow API. Indian transactional SMS must
 * use a DLT-registered template, so `templateId` (or MSG91_SMS_TEMPLATE_ID)
 * is required; `body` is only used for our delivery log / debugging and is
 * NOT sent as free text. Template variables go in `vars`.
 */
export async function msg91SendSms(args: {
  phone: NormalizedIndianPhone
  templateId?: string
  vars?: Record<string, string | number>
}): Promise<ProviderResult> {
  const templateId = args.templateId || env('MSG91_SMS_TEMPLATE_ID')
  const missing: string[] = []
  if (!env('MSG91_AUTH_KEY')) missing.push('MSG91_AUTH_KEY')
  if (!env('MSG91_SENDER_ID')) missing.push('MSG91_SENDER_ID')
  if (!templateId) missing.push('MSG91_SMS_TEMPLATE_ID')
  if (missing.length) throw new MessagingNotConfigured('sms', missing)

  const vars: Record<string, string> = {}
  for (const [k, v] of Object.entries(args.vars || {})) vars[k] = String(v)
  const json = await postJson(
    'sms',
    'msg91',
    'https://control.msg91.com/api/v5/flow/',
    { authkey: env('MSG91_AUTH_KEY') },
    {
      template_id: templateId,
      sender: env('MSG91_SENDER_ID'),
      short_url: '0',
      recipients: [{ mobiles: args.phone.withCountryCode, ...vars }],
    },
  )
  if (json?.type !== 'success') {
    throw new MessagingDeliveryError('sms', 'msg91', 'MSG91 did not accept the SMS')
  }
  return { provider: 'msg91', providerMessageId: typeof json.message === 'string' ? json.message : undefined }
}

// ---------- WhatsApp ----------

/** Provider-side template name; WHATSAPP_TEMPLATE_<NAME> env overrides ours. */
export function resolveWhatsAppTemplateName(template: string): string {
  return env(`WHATSAPP_TEMPLATE_${template.toUpperCase()}`) || template
}

export async function msg91SendWhatsApp(args: {
  phone: NormalizedIndianPhone
  template: string
  orderedVars: string[]
  lang: MessagingLang
}): Promise<ProviderResult> {
  const missing = whatsappMissingEnv()
  if (missing.length) throw new MessagingNotConfigured('whatsapp', missing)
  const components: Record<string, { type: 'text'; value: string }> = {}
  args.orderedVars.forEach((value, i) => {
    components[`body_${i + 1}`] = { type: 'text', value }
  })
  const json = await postJson(
    'whatsapp',
    'msg91',
    'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/',
    { authkey: env('MSG91_AUTH_KEY') },
    {
      integrated_number: env('MSG91_WHATSAPP_NUMBER').replace(/^\+/, ''),
      content_type: 'template',
      payload: {
        messaging_product: 'whatsapp',
        type: 'template',
        template: {
          name: resolveWhatsAppTemplateName(args.template),
          language: { code: args.lang, policy: 'deterministic' },
          to_and_components: [{ to: [args.phone.withCountryCode], components }],
        },
      },
    },
  )
  if (json && json.status === 'error') {
    throw new MessagingDeliveryError('whatsapp', 'msg91', 'MSG91 did not accept the WhatsApp message')
  }
  return { provider: 'msg91', providerMessageId: json?.data?.[0]?.message_id || json?.message_id }
}

export async function twilioSendWhatsApp(args: {
  phone: NormalizedIndianPhone
  template: string
  orderedVars: string[]
  /** Rendered body, used only when no Twilio ContentSid template is mapped. */
  fallbackBody?: string
}): Promise<ProviderResult> {
  const missing = whatsappMissingEnv()
  if (missing.length) throw new MessagingNotConfigured('whatsapp', missing)
  const sid = env('TWILIO_ACCOUNT_SID')
  const from = env('TWILIO_WHATSAPP_FROM')
  const contentSid = resolveWhatsAppTemplateName(args.template)
  const form = new URLSearchParams({
    From: from.startsWith('whatsapp:') ? from : `whatsapp:${from}`,
    To: `whatsapp:${args.phone.e164}`,
  })
  if (/^HX[0-9a-fA-F]+$/.test(contentSid)) {
    // Approved Twilio Content template (required outside the 24h window).
    form.set('ContentSid', contentSid)
    const vars: Record<string, string> = {}
    args.orderedVars.forEach((v, i) => { vars[String(i + 1)] = v })
    form.set('ContentVariables', JSON.stringify(vars))
  } else if (args.fallbackBody) {
    // Free-form body: only deliverable inside WhatsApp's 24h service
    // window. Map WHATSAPP_TEMPLATE_<NAME>=HX... for production use.
    form.set('Body', args.fallbackBody)
  } else {
    throw new MessagingNotConfigured('whatsapp', [`WHATSAPP_TEMPLATE_${args.template.toUpperCase()}`])
  }
  let res: Response
  try {
    res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${env('TWILIO_AUTH_TOKEN')}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new MessagingDeliveryError('whatsapp', 'twilio', 'Twilio request failed (network/timeout)')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) {
    throw new MessagingDeliveryError('whatsapp', 'twilio', `Twilio rejected the message (HTTP ${res.status})`, res.status)
  }
  return { provider: 'twilio', providerMessageId: json?.sid }
}
