// Message templates: Hindi, English, Marathi, Bengali, Tamil
// (audit D-5: server text was hi/en only while the UI offers 13
// languages). Hindi remains the rural-first default for patient
// messaging when no language is known; a known-but-unsupported
// language falls back to English — and that fallback is explicit via
// resolveMessagingLang() so callers/logs never claim a Marathi user
// got Marathi when they got English.
//
// Coverage honesty: mr/bn/ta copy below is machine-drafted in the same
// register as the hi/en originals and needs native-speaker review
// before go-live, exactly like the beta UI packs. The other 8 UI
// languages (as/gu/kn/ml/or/pa/te/ur) have NO template copy yet and
// fall back to English.
//
// IMPORTANT (DLT): in India, transactional SMS must match a DLT-registered
// template exactly, per language. The strings below are the copy to
// register with MSG91 / the DLT portal for each language; the provider
// template IDs come from env (see index.ts). WhatsApp templates must
// likewise be created/approved in the provider console under these
// names (or mapped via WHATSAPP_TEMPLATE_* env vars) FOR EACH language
// code (hi/en/mr/bn/ta), with body variables in the order listed in
// `vars`. Until a language variant is approved provider-side, sending
// that language code will fail closed at the provider — it will not
// silently send English.

export const MESSAGING_LANGS = ['hi', 'en', 'mr', 'bn', 'ta'] as const
export type MessagingLang = (typeof MESSAGING_LANGS)[number]

export function isMessagingLang(lang?: string | null): lang is MessagingLang {
  return !!lang && (MESSAGING_LANGS as readonly string[]).includes(lang)
}

export interface ResolvedMessagingLang {
  /** Language the template will actually render in. */
  lang: MessagingLang
  /** Language the caller asked for (null when unknown). */
  requested: string | null
  /** True when requested was a real language we have no copy for and
   *  English is being sent instead. Unknown/absent language is not a
   *  fallback — English is the documented default then. */
  fellBack: boolean
}

export function resolveMessagingLang(lang?: string | null): ResolvedMessagingLang {
  const requested = lang?.trim().toLowerCase() || null
  if (isMessagingLang(requested)) return { lang: requested, requested, fellBack: false }
  return { lang: 'en', requested, fellBack: requested !== null && requested !== 'en' }
}

export function toMessagingLang(lang?: string | null): MessagingLang {
  return resolveMessagingLang(lang).lang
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
  mr: string
  bn: string
  ta: string
}

export const MESSAGE_TEMPLATES: Record<MessageTemplateName, TemplateDef> = {
  otp: {
    vars: ['otp'],
    hi: 'Swasth: आपका OTP {otp} है। यह 5 मिनट तक मान्य है। किसी के साथ साझा न करें।',
    en: 'Swasth: Your OTP is {otp}. Valid for 5 minutes. Do not share it with anyone.',
    mr: 'Swasth: तुमचा OTP {otp} आहे. तो 5 मिनिटे वैध आहे. कोणाशीही शेअर करू नका.',
    bn: 'Swasth: আপনার OTP {otp}। এটি 5 মিনিট পর্যন্ত বৈধ। কারো সঙ্গে শেয়ার করবেন না।',
    ta: 'Swasth: உங்கள் OTP {otp}. இது 5 நிமிடங்கள் செல்லுபடியாகும். யாருடனும் பகிர வேண்டாம்.',
  },
  order_confirmed: {
    vars: ['orderId', 'pharmacyName'],
    hi: 'Swasth: आपका ऑर्डर {orderId} {pharmacyName} द्वारा कन्फर्म हो गया है। हम आपको आगे की जानकारी भेजेंगे।',
    en: 'Swasth: Your order {orderId} is confirmed by {pharmacyName}. We will keep you updated.',
    mr: 'Swasth: तुमची ऑर्डर {orderId} {pharmacyName} यांनी निश्चित केली आहे. आम्ही तुम्हाला पुढील माहिती पाठवू.',
    bn: 'Swasth: আপনার অর্ডার {orderId} {pharmacyName} নিশ্চিত করেছে। আমরা আপনাকে পরবর্তী তথ্য পাঠাব।',
    ta: 'Swasth: உங்கள் ஆர்டர் {orderId} {pharmacyName} ஆல் உறுதிப்படுத்தப்பட்டது. அடுத்த தகவலை நாங்கள் அனுப்புவோம்.',
  },
  order_out_for_delivery: {
    vars: ['orderId'],
    hi: 'Swasth: आपका ऑर्डर {orderId} डिलीवरी के लिए निकल चुका है। कृपया फ़ोन पास रखें।',
    en: 'Swasth: Your order {orderId} is out for delivery. Please keep your phone nearby.',
    mr: 'Swasth: तुमची ऑर्डर {orderId} डिलिव्हरीसाठी निघाली आहे. कृपया फोन जवळ ठेवा.',
    bn: 'Swasth: আপনার অর্ডার {orderId} ডেলিভারির জন্য বেরিয়েছে। অনুগ্রহ করে ফোন কাছে রাখুন।',
    ta: 'Swasth: உங்கள் ஆர்டர் {orderId} டெலிவரிக்காக புறப்பட்டுவிட்டது. தயவுசெய்து தொலைபேசியை அருகில் வைத்திருங்கள்.',
  },
  order_delivered: {
    vars: ['orderId'],
    hi: 'Swasth: आपका ऑर्डर {orderId} डिलीवर हो गया है। दवाई की जानकारी के लिए पैकेट पर लिखा निर्देश पढ़ें। स्वस्थ रहें!',
    en: 'Swasth: Your order {orderId} has been delivered. Please read the instructions on the pack. Stay healthy!',
    mr: 'Swasth: तुमची ऑर्डर {orderId} पोहोचली आहे. औषधाची माहिती पॅकेटवरील सूचनांमध्ये वाचा. स्वस्थ रहा!',
    bn: 'Swasth: আপনার অর্ডার {orderId} পৌঁছে গেছে। ওষুধের তথ্যের জন্য প্যাকেটের নির্দেশ পড়ুন। সুস্থ থাকুন!',
    ta: 'Swasth: உங்கள் ஆர்டர் {orderId} வழங்கப்பட்டுவிட்டது. மருந்து தகவலுக்கு பாக்கெட்டில் உள்ள வழிமுறைகளைப் படியுங்கள். ஆரோக்கியமாக இருங்கள்!',
  },
  licence_expiry: {
    vars: ['pharmacyName', 'expiryDate'],
    hi: 'Swasth: {pharmacyName} का ड्रग लाइसेंस {expiryDate} को समाप्त हो रहा है। कृपया समय पर नवीनीकरण कराएं, अन्यथा ऑर्डर बंद हो सकते हैं।',
    en: 'Swasth: The drug licence for {pharmacyName} expires on {expiryDate}. Please renew in time to avoid order stoppage.',
    mr: 'Swasth: {pharmacyName} यांचा ड्रग परवाना {expiryDate} रोजी संपत आहे. कृपया वेळेत नूतनीकरण करा, अन्यथा ऑर्डर बंद होऊ शकतात.',
    bn: 'Swasth: {pharmacyName}-এর ড্রাগ লাইসেন্স {expiryDate} তারিখে শেষ হচ্ছে। অনুগ্রহ করে সময়মতো নবায়ন করুন, নাহলে অর্ডার বন্ধ হতে পারে।',
    ta: 'Swasth: {pharmacyName} இன் மருந்து உரிமம் {expiryDate} அன்று காலாவதியாகிறது. தயவுசெய்து சரியான நேரத்தில் புதுப்பிக்கவும், இல்லையெனில் ஆர்டர்கள் நிறுத்தப்படலாம்.',
  },
}

export function isMessageTemplateName(name: string): name is MessageTemplateName {
  return name in MESSAGE_TEMPLATES
}

/** Render a template body. Missing vars render as empty string, never "undefined".
 *  Unsupported languages render English — use resolveMessagingLang()
 *  when the caller needs to know that happened. */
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
