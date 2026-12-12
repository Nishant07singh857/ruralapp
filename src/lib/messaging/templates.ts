// Message templates, Hindi + English. Hindi is the default language for
// patient-facing messaging (rural-first); unknown languages fall back to
// English. mr/bn/ta message copy is not written yet — those users get
// English here until translations land (UI i18n has the same fallback).
//
// IMPORTANT (DLT): in India, transactional SMS must match a DLT-registered
// template exactly. The strings below are the copy to register with MSG91 /
// the DLT portal; the provider template IDs come from env (see index.ts).
// WhatsApp templates must likewise be created/approved in the provider
// console under these names (or mapped via WHATSAPP_TEMPLATE_* env vars),
// with body variables in the order listed in `vars`.

export type MessagingLang = 'hi' | 'en'

export function toMessagingLang(lang?: string | null): MessagingLang {
  return lang === 'hi' ? 'hi' : 'en'
}

export type MessageTemplateName =
  | 'otp'
  | 'order_confirmed'
  | 'order_out_for_delivery'
  | 'order_delivered'
  | 'licence_expiry'

interface TemplateDef {
  /** Ordered body variable names (WhatsApp body_1, body_2, ... / MSG91 vars). */
  vars: string[]
  hi: string
  en: string
}

export const MESSAGE_TEMPLATES: Record<MessageTemplateName, TemplateDef> = {
  otp: {
    vars: ['otp'],
    hi: 'Swasth: आपका OTP {otp} है। यह 5 मिनट तक मान्य है। किसी के साथ साझा न करें।',
    en: 'Swasth: Your OTP is {otp}. Valid for 5 minutes. Do not share it with anyone.',
  },
  order_confirmed: {
    vars: ['orderId', 'pharmacyName'],
    hi: 'Swasth: आपका ऑर्डर {orderId} {pharmacyName} द्वारा कन्फर्म हो गया है। हम आपको आगे की जानकारी भेजेंगे।',
    en: 'Swasth: Your order {orderId} is confirmed by {pharmacyName}. We will keep you updated.',
  },
  order_out_for_delivery: {
    vars: ['orderId'],
    hi: 'Swasth: आपका ऑर्डर {orderId} डिलीवरी के लिए निकल चुका है। कृपया फ़ोन पास रखें।',
    en: 'Swasth: Your order {orderId} is out for delivery. Please keep your phone nearby.',
  },
  order_delivered: {
    vars: ['orderId'],
    hi: 'Swasth: आपका ऑर्डर {orderId} डिलीवर हो गया है। दवाई की जानकारी के लिए पैकेट पर लिखा निर्देश पढ़ें। स्वस्थ रहें!',
    en: 'Swasth: Your order {orderId} has been delivered. Please read the instructions on the pack. Stay healthy!',
  },
  licence_expiry: {
    vars: ['pharmacyName', 'expiryDate'],
    hi: 'Swasth: {pharmacyName} का ड्रग लाइसेंस {expiryDate} को समाप्त हो रहा है। कृपया समय पर नवीनीकरण कराएं, अन्यथा ऑर्डर बंद हो सकते हैं।',
    en: 'Swasth: The drug licence for {pharmacyName} expires on {expiryDate}. Please renew in time to avoid order stoppage.',
  },
}

export function isMessageTemplateName(name: string): name is MessageTemplateName {
  return name in MESSAGE_TEMPLATES
}

/** Render a template body. Missing vars render as empty string, never "undefined". */
export function renderTemplate(
  name: MessageTemplateName,
  lang: string | null | undefined,
  vars: Record<string, string | number> = {},
): string {
  const def = MESSAGE_TEMPLATES[name]
  let body = def[toMessagingLang(lang)]
  for (const key of def.vars) {
    body = body.replaceAll(`{${key}}`, vars[key] === undefined ? '' : String(vars[key]))
  }
  return body
}

/** Ordered variable values for provider template APIs (body_1, body_2, ...). */
export function orderedTemplateVars(
  name: MessageTemplateName,
  vars: Record<string, string | number> = {},
): string[] {
  return MESSAGE_TEMPLATES[name].vars.map((k) => (vars[k] === undefined ? '' : String(vars[k])))
}
