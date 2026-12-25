// Voice navigation parser — patient section only (public site + /app
// patient panel). "Jo bolo, turant vo khole": a spoken page name or a
// medicine search resolves to a route the UI opens immediately, with no
// confirmation round-trip.
//
// This sits beside lib/voice/* (health intents, role-wide operator
// commands, speech engine) and reuses its emergency detection and
// transcript normalization instead of duplicating them. It deliberately
// covers ONLY patient/public destinations — pharmacy/doctor/lab/
// delivery/ASHA/admin panels keep their existing voice components and
// get nothing from here.
//
// Safety: voice only ever NAVIGATES. "order kar do" / "payment karo" /
// "order cancel karo" open the relevant page (cart / checkout / orders)
// with `sensitive: true` so the UI can say the final tap is the user's —
// nothing is submitted, paid, cancelled or deleted by voice.

import { normalizeTranscript, parseVoiceIntent } from './voice/intent'

export type VoiceNavSurface = 'public' | 'patient'

export type VoiceNavResult =
  | {
      kind: 'navigate'
      href: string
      labelEn: string
      labelHi: string
      /** Medicine search text, when the command was a search. */
      query?: string
      /** Destination needs a session; href already points at login?next=. */
      needsLogin?: boolean
      /** Order/payment-type ask: page opened only, user taps to act. */
      sensitive?: boolean
      target: string
    }
  | { kind: 'back' }
  | { kind: 'emergency' }
  | { kind: 'unknown' }

interface PageEntry {
  target: string
  labelEn: string
  labelHi: string
  aliases: string[]
  publicHref: string
  patientHref: string
  /** Patient-only page: guests go to login with ?next= first. */
  patientOnly?: boolean
}

const loginNext = (path: string) => `/login?next=${encodeURIComponent(path)}`

const PAGES: PageEntry[] = [
  {
    target: 'medicines', labelEn: 'Medicines', labelHi: 'दवाइयाँ',
    aliases: ['medicines', 'medicine', 'dawaiyan', 'dawai', 'dawa', 'दवाइयाँ', 'दवाई', 'दवा', 'all medicines', 'medicine list', 'dawai list'],
    publicHref: '/medicines', patientHref: '/app/medicines',
  },
  {
    target: 'doctors', labelEn: 'Doctors', labelHi: 'डॉक्टर',
    aliases: ['doctors', 'doctor', 'doctor list', 'डॉक्टर', 'डॉक्टर सूची'],
    publicHref: '/doctors', patientHref: '/app/doctors',
  },
  {
    target: 'labs', labelEn: 'Lab tests', labelHi: 'लैब टेस्ट',
    aliases: ['lab tests', 'lab test', 'labs', 'lab', 'test list', 'लैब टेस्ट', 'लैब', 'टेस्ट', 'jaanch', 'जाँच', 'जांच'],
    publicHref: '/labs', patientHref: '/app/labs',
  },
  {
    target: 'pharmacies', labelEn: 'Pharmacies', labelHi: 'दवा दुकानें',
    aliases: ['pharmacies', 'pharmacy', 'dawai dukan', 'dukan', 'फार्मेसी', 'दुकान', 'दवा दुकान'],
    publicHref: '/pharmacies', patientHref: '/app/pharmacies',
  },
  {
    target: 'home', labelEn: 'Home', labelHi: 'घर',
    aliases: ['home page', 'home', 'ghar', 'main page', 'होम', 'घर', 'मुख्य पेज'],
    publicHref: '/', patientHref: '/app',
  },
  {
    target: 'login', labelEn: 'Login', labelHi: 'लॉगिन',
    aliases: ['login karo', 'login', 'log in', 'sign in', 'लॉगिन करो', 'लॉगिन'],
    publicHref: '/login', patientHref: '/app',
  },
  {
    target: 'register', labelEn: 'Register', labelHi: 'रजिस्टर',
    aliases: ['register karo', 'register', 'sign up', 'naya account', 'account banao', 'रजिस्टर', 'नया अकाउंट', 'अकाउंट बनाओ'],
    publicHref: '/register', patientHref: '/app',
  },
  {
    target: 'help', labelEn: 'Help', labelHi: 'मदद',
    aliases: ['help page', 'help', 'madad', 'sahayata', 'मदद', 'सहायता'],
    publicHref: '/help', patientHref: '/app/support',
  },
  {
    target: 'cart', labelEn: 'Cart', labelHi: 'टोकरी',
    aliases: ['cart', 'tokri', 'कार्ट', 'टोकरी'],
    publicHref: loginNext('/app/cart'), patientHref: '/app/cart', patientOnly: true,
  },
  {
    target: 'orders', labelEn: 'My orders', labelHi: 'मेरे ऑर्डर',
    aliases: ['my orders', 'orders', 'mera order', 'order kahan', 'order status', 'मेरे ऑर्डर', 'मेरा ऑर्डर', 'ऑर्डर कहाँ'],
    publicHref: loginNext('/app/orders'), patientHref: '/app/orders', patientOnly: true,
  },
  {
    target: 'prescriptions', labelEn: 'Prescriptions', labelHi: 'पर्ची',
    aliases: ['prescriptions', 'prescription', 'meri parchi', 'parchi', 'प्रिस्क्रिप्शन', 'पर्ची'],
    publicHref: loginNext('/app/prescriptions'), patientHref: '/app/prescriptions', patientOnly: true,
  },
  {
    target: 'profile', labelEn: 'Profile', labelHi: 'प्रोफ़ाइल',
    aliases: ['my profile', 'mera profile', 'profile', 'मेरा प्रोफ़ाइल', 'प्रोफ़ाइल'],
    publicHref: loginNext('/app/profile'), patientHref: '/app/profile', patientOnly: true,
  },
  {
    target: 'appointments', labelEn: 'My appointments', labelHi: 'मेरी अपॉइंटमेंट',
    aliases: ['my appointments', 'appointments', 'meri appointment', 'appointment', 'मेरी अपॉइंटमेंट', 'अपॉइंटमेंट'],
    publicHref: loginNext('/app/appointments'), patientHref: '/app/appointments', patientOnly: true,
  },
  {
    target: 'records', labelEn: 'Health records', labelHi: 'रिपोर्ट और रिकॉर्ड',
    aliases: ['health records', 'records', 'meri report', 'reports', 'report', 'रिपोर्ट', 'रिकॉर्ड'],
    publicHref: loginNext('/app/records'), patientHref: '/app/records', patientOnly: true,
  },
  {
    target: 'family', labelEn: 'Family', labelHi: 'परिवार',
    aliases: ['family', 'parivar', 'परिवार'],
    publicHref: loginNext('/app/family'), patientHref: '/app/family', patientOnly: true,
  },
  {
    target: 'refills', labelEn: 'Refills', labelHi: 'रिफिल',
    aliases: ['refills', 'refill', 'रिफिल'],
    publicHref: loginNext('/app/refills'), patientHref: '/app/refills', patientOnly: true,
  },
  {
    target: 'voice-order', labelEn: 'Voice order', labelHi: 'बोलकर ऑर्डर',
    aliases: ['voice order', 'bolkar order', 'bol ke order', 'voice page', 'बोलकर ऑर्डर'],
    publicHref: loginNext('/app/voice-order'), patientHref: '/app/voice-order', patientOnly: true,
  },
]

// Verbs/filler that frame a command but are not part of the destination
// or the search text.
const OPEN_VERBS = [
  'kholo', 'khol do', 'khol', 'open', 'dikhao', 'dikha do', 'show', 'jao',
  'jaana hai', 'jana hai', 'le chalo', 'chalo', 'par jao', 'mein jao',
  'me jao', 'page kholo', 'screen kholo', 'please', 'zara', 'mujhe',
  'खोलो', 'खोल दो', 'दिखाओ', 'जाओ', 'ले चलो', 'कृपया', 'मुझे',
]
const SEARCH_VERBS = [
  'search karo', 'search kar do', 'search', 'dhundo', 'dhundho', 'dhoondo',
  'dhundh do', 'khojo', 'khoj do', 'khoj', 'find karo', 'find',
  'ढूँढो', 'ढूंढो', 'खोजो', 'सर्च करो', 'सर्च',
]
const WANT_VERBS = [
  'order kar do', 'order karo', 'order karna hai', 'mangao', 'mangwao',
  'chahiye', 'bhej do', 'le aao', 'la do', 'de do',
  'ऑर्डर कर दो', 'ऑर्डर करो', 'मंगाओ', 'चाहिए', 'भेज दो', 'दे दो',
]
const FILLER = [
  'dawai mein', 'dawa mein', 'medicines mein', 'medicine mein', 'mein', 'me',
  'ki dawai', 'ki dawa', 'ka', 'ki', 'ke', 'ko', 'hai', 'hain', 'wala', 'wali',
  'दवाई में', 'में', 'की दवाई', 'का', 'की', 'के', 'को', 'है', 'वाला', 'वाली',
]

function containsPhrase(text: string, phrase: string): boolean {
  return (
    text === phrase ||
    text.includes(` ${phrase} `) ||
    text.startsWith(`${phrase} `) ||
    text.endsWith(` ${phrase}`)
  )
}

function stripPhrases(text: string, phrases: string[]): string {
  let s = ` ${text} `
  for (const p of [...phrases].sort((a, b) => b.length - a.length)) {
    s = s.split(` ${p} `).join(' ')
  }
  return s.trim().replace(/\s+/g, ' ')
}

/** Longest-alias page match, so "lab test" beats "test"-style fragments. */
function matchPage(text: string): PageEntry | null {
  let best: { page: PageEntry; len: number } | null = null
  for (const page of PAGES) {
    for (const alias of page.aliases) {
      if (containsPhrase(text, alias) && (!best || alias.length > best.len)) {
        best = { page, len: alias.length }
      }
    }
  }
  return best?.page ?? null
}

function pageResult(page: PageEntry, surface: VoiceNavSurface): VoiceNavResult {
  return {
    kind: 'navigate',
    target: page.target,
    labelEn: page.labelEn,
    labelHi: page.labelHi,
    href: surface === 'patient' ? page.patientHref : page.publicHref,
    needsLogin: surface === 'public' && !!page.patientOnly,
  }
}

/**
 * Medicine search route. Public catalogue honours ?q= (catalogue-sections);
 * the patient find-medicine screen reads viewParams.query, which the shell
 * syncs from ?query=.
 */
export function medicineSearchHref(query: string, surface: VoiceNavSurface): string {
  const q = encodeURIComponent(query)
  return surface === 'patient' ? `/app/medicines?query=${q}` : `/medicines/all?q=${q}`
}

function searchResult(query: string, surface: VoiceNavSurface): VoiceNavResult {
  return {
    kind: 'navigate',
    target: 'medicine-search',
    labelEn: `Medicines: ${query}`,
    labelHi: `दवाइयाँ: ${query}`,
    href: medicineSearchHref(query, surface),
    query,
  }
}

// Order/payment/cancel asks: open the page, never perform the action.
const SENSITIVE: { phrases: string[]; target: string }[] = [
  { phrases: ['payment karo', 'pay karo', 'pay kar do', 'bhugtan karo', 'checkout karo', 'payment', 'भुगतान करो', 'पेमेंट करो'], target: 'checkout' },
  { phrases: ['order place karo', 'place order', 'order confirm karo', 'confirm order', 'order pakka karo', 'ऑर्डर पक्का करो'], target: 'cart' },
  { phrases: ['order cancel karo', 'cancel order', 'order radd karo', 'ऑर्डर रद्द करो'], target: 'orders' },
]

export function parseVoiceNav(raw: string, surface: VoiceNavSurface): VoiceNavResult {
  const text = normalizeTranscript(raw)
  if (!text) return { kind: 'unknown' }

  // Emergency red flags first (shared detection with the health flow):
  // the UI shows 112 guidance, never a page.
  if (parseVoiceIntent(text).intent === 'emergency') return { kind: 'emergency' }

  if (['wapas jao', 'wapas', 'peeche jao', 'go back', 'back', 'वापस जाओ', 'वापस', 'पीछे जाओ'].some((p) => text === p)) {
    return { kind: 'back' }
  }

  // Sensitive actions: route to the page only, flagged for the UI note.
  for (const s of SENSITIVE) {
    if (s.phrases.some((p) => containsPhrase(text, p))) {
      const href = s.target === 'checkout' ? '/app/checkout' : s.target === 'cart' ? '/app/cart' : '/app/orders'
      const labels: Record<string, [string, string]> = {
        checkout: ['Checkout', 'चेकआउट'],
        cart: ['Cart', 'टोकरी'],
        orders: ['My orders', 'मेरे ऑर्डर'],
      }
      const [labelEn, labelHi] = labels[s.target]
      return {
        kind: 'navigate',
        target: s.target,
        labelEn,
        labelHi,
        href: surface === 'patient' ? href : loginNext(href),
        needsLogin: surface === 'public',
        sensitive: true,
      }
    }
  }

  const stripped = stripPhrases(text, OPEN_VERBS)

  // Bare "order karo / checkout" (no medicine named): open cart/checkout
  // only — the placing/paying tap stays with the user.
  if (['order karo', 'order kar do', 'ऑर्डर करो', 'ऑर्डर कर दो'].includes(stripped)) {
    return {
      kind: 'navigate', target: 'cart', labelEn: 'Cart', labelHi: 'टोकरी',
      href: surface === 'patient' ? '/app/cart' : loginNext('/app/cart'),
      needsLogin: surface === 'public', sensitive: true,
    }
  }
  if (['checkout', 'चेकआउट'].includes(stripped)) {
    return {
      kind: 'navigate', target: 'checkout', labelEn: 'Checkout', labelHi: 'चेकआउट',
      href: surface === 'patient' ? '/app/checkout' : loginNext('/app/checkout'),
      needsLogin: surface === 'public', sensitive: true,
    }
  }

  // Explicit search: "paracetamol dhundo", "search paracetamol",
  // "dawai mein crocin khojo". Whatever remains is the query as spoken.
  if (SEARCH_VERBS.some((v) => containsPhrase(text, v))) {
    const query = stripPhrases(stripped, [...SEARCH_VERBS, ...FILLER, 'dawai', 'dawa', 'medicine', 'medicines', 'दवाई', 'दवा'])
    if (query.length >= 2) return searchResult(query, surface)
    return pageResult(PAGES[0], surface)
  }

  // A page name (with or without "kholo/dikhao") opens at once. Checked
  // before the want-verbs so "cart kholo" / "mera order kahan hai" can
  // never be misread as placing an order.
  const page = matchPage(stripped) || matchPage(text)
  if (page) {
    // "paracetamol ki dawai chahiye" contains "dawai" but is a medicine
    // ask, not the medicines page: a want-verb plus leftover words that
    // are not just the page name means search/voice-order below.
    const leftover = stripPhrases(stripped, [...page.aliases, ...WANT_VERBS, ...FILLER])
    const isWant = WANT_VERBS.some((v) => containsPhrase(text, v))
    if (!(isWant && leftover.length >= 2)) return pageResult(page, surface)
  }

  // Medicine ask: "paracetamol chahiye", "crocin order karo". Patients go
  // to the voice-order flow (it readback-confirms before anything is
  // posted); guests land on the catalogue search for that medicine.
  if (WANT_VERBS.some((v) => containsPhrase(text, v))) {
    const query = stripPhrases(stripped, [...WANT_VERBS, ...FILLER, 'dawai', 'dawa', 'medicine', 'medicines', 'दवाई', 'दवा'])
    if (query.length >= 2) {
      if (surface === 'patient') {
        return {
          kind: 'navigate', target: 'voice-order',
          labelEn: 'Voice order', labelHi: 'बोलकर ऑर्डर',
          href: '/app/voice-order', query,
        }
      }
      return searchResult(query, surface)
    }
    return pageResult(PAGES[0], surface)
  }

  // "paracetamol dikhao" — an open-verb with leftover words that named no
  // page is a medicine search for those words.
  if (stripped && stripped !== text) {
    const query = stripPhrases(stripped, FILLER)
    if (query.length >= 2) return searchResult(query, surface)
  }

  return { kind: 'unknown' }
}

/** Example commands shown in the mic panel (also tappable). */
export const VOICE_NAV_EXAMPLES: Record<VoiceNavSurface, { en: string[]; hi: string[] }> = {
  public: {
    en: ['Medicines', 'Doctor', 'Lab test', 'Paracetamol search', 'Login', 'Help'],
    hi: ['दवाई खोलो', 'डॉक्टर', 'लैब टेस्ट', 'पैरासिटामोल ढूँढो', 'लॉगिन', 'मदद'],
  },
  patient: {
    en: ['My orders', 'Cart', 'Prescription', 'Paracetamol search', 'Doctor', 'Profile'],
    hi: ['मेरा ऑर्डर', 'टोकरी', 'पर्ची', 'पैरासिटामोल ढूँढो', 'डॉक्टर', 'प्रोफ़ाइल'],
  },
}
