// Voice operation commands (papa: "voice se complete operate, jo bole vo
// khule, jo select kiya ho") — pure parsers, no I/O, no transcript logging.
//
// This is the layer ABOVE lib/voice/intent.ts (health requests). It covers
// operating the whole app by voice for EVERY role:
//   - navigation to every page of every role (patient / pharmacy / doctor /
//     lab / delivery / admin) + auth + public pages, role-checked: a page
//     outside the signed-in role is reported as blocked, never opened
//     (the shell guard would bounce it anyway — voice must explain, not
//     silently fail or land somewhere else);
//   - selection ("pehla wala kholo", "select <name>", "<name> dabao");
//   - scroll / back / repeat / stop / help / read-page / read-form;
//   - form fill by voice ("naam mein Ramesh likho", "fill city with
//     Patna") with readback, and form submit ONLY after readback+confirm;
//   - safety gates: password / OTP / PIN / card fields are never filled
//     or read back by voice; payment / delete / approve-type actions are
//     never executed on a single utterance (explicit confirm, and payment
//     itself stays a tap — same rule as the voice hero checkout).
//
// Spoken lines are hi/en here (same pattern as lib/role-home.ts); other
// languages fall back to the English line spoken in that locale until the
// i18n catalogue carries them.

import { normalizeTranscript } from './intent'
import { VIEW_PATHS, allowedRolesForPath } from '@/lib/routes'
import type { AuthView, ViewKey } from '@/store/app-store'
import type { ListenError } from './speech'

export interface NavEntry {
  view?: ViewKey
  authView?: AuthView
  /** Public path (no store view). */
  path?: string
  labelEn: string
  labelHi: string
  aliases: string[]
}

const e = (
  view: ViewKey | undefined,
  labelEn: string,
  labelHi: string,
  aliases: string[],
  extra?: Partial<NavEntry>,
): NavEntry => ({ view, labelEn, labelHi, aliases, ...extra })

// Every ViewKey that is a place a person can ask to open. Detail screens
// (medicine-detail, order-detail, consult rooms...) need an id, so they
// are reached by selecting the item on its list — voice selection below —
// not by a bare page name.
export const VOICE_NAV_CATALOG: NavEntry[] = [
  // ---- patient ----
  e('home', 'Home', 'घर', ['home', 'ghar', 'घर', 'होम', 'main page', 'mukhy page']),
  e('find-medicine', 'Find medicine', 'दवाई खोजो', ['find medicine', 'medicine search', 'search medicine', 'dawai khojo', 'dawa khojo', 'dawai dhundo', 'दवाई खोजो', 'दवाई ढूँढो', 'medicines', 'dawaiyan', 'दवाइयाँ']),
  e('pharmacies', 'Pharmacies', 'दवा दुकानें', ['pharmacies', 'pharmacy', 'dukan', 'dawai dukan', 'दुकान', 'फार्मेसी', 'औषध दुकान', 'ফার্মেসি', 'மருந்தகம்', 'ఫార్మసీ']),
  e('prescriptions', 'Prescriptions', 'पर्ची', ['prescriptions', 'prescription', 'parchi', 'meri parchi', 'पर्ची', 'प्रिस्क्रिप्शन', 'প্রেসক্রিপশন', 'மருந்துச் சீட்டு', 'ప్రిస్క్రిప్షన్']),
  e('prescription-upload', 'Upload prescription', 'पर्ची अपलोड', ['upload prescription', 'parchi upload', 'prescription upload', 'पर्ची अपलोड']),
  e('prescription-ocr', 'Scan prescription', 'पर्ची स्कैन', ['scan prescription', 'parchi scan', 'prescription scan', 'ocr']),
  e('request-list', 'My requests', 'मेरी रिक्वेस्ट', ['my requests', 'requests', 'meri request', 'request kahan', 'रिक्वेस्ट', 'मेरी रिक्वेस्ट']),
  e('request-create', 'New request', 'नई रिक्वेस्ट', ['new request', 'nayi request', 'request banao', 'नई रिक्वेस्ट']),
  e('orders', 'My orders', 'मेरे ऑर्डर', ['my orders', 'orders', 'mera order', 'order kahan', 'मेरा ऑर्डर', 'ऑर्डर', 'माझी ऑर्डर', 'আমার অর্ডার', 'என் ஆர்டர்', 'నా ఆర్డర్']),
  e('cart', 'Cart', 'टोकरी', ['cart', 'tokri', 'कार्ट', 'टोकरी', 'কার্ট', 'கார்ட்', 'కార్ట్']),
  e('checkout', 'Checkout', 'चेकआउट', ['checkout', 'check out', 'payment page', 'चेकआउट']),
  e('family', 'Family', 'परिवार', ['family', 'parivar', 'परिवार', 'कुटुंब', 'পরিবার', 'குடும்பம்', 'కుటుంబం']),
  e('records', 'Health records', 'रिपोर्ट और रिकॉर्ड', ['records', 'health records', 'meri report', 'reports', 'report', 'रिपोर्ट', 'रिकॉर्ड']),
  e('doctors', 'Doctors', 'डॉक्टर', ['doctors', 'doctor', 'doctor list', 'doctor page', 'डॉक्टर सूची', 'डॉक्टर']),
  e('appointments', 'My appointments', 'मेरी अपॉइंटमेंट', ['my appointments', 'appointments', 'appointment', 'meri appointment', 'अपॉइंटमेंट', 'मेरी अपॉइंटमेंट']),
  e('book-appointment', 'Book appointment', 'अपॉइंटमेंट बुक करो', ['book appointment', 'appointment book', 'अपॉइंटमेंट बुक']),
  e('labs', 'Labs', 'लैब', ['labs', 'lab', 'lab test', 'test page', 'test', 'लैब', 'टेस्ट']),
  e('lab-booking', 'Book lab test', 'टेस्ट बुक करो', ['book lab test', 'book test', 'test book', 'टेस्ट बुक']),
  e('lab-orders', 'Lab orders', 'लैब ऑर्डर', ['lab orders', 'my lab orders', 'mere test', 'lab report order', 'लैब ऑर्डर']),
  e('reviews', 'Reviews', 'रिव्यू', ['reviews', 'review', 'रिव्यू']),
  e('support', 'Help and support', 'मदद', ['support', 'help', 'madad', 'sahayata', 'मदद', 'सहायता', 'मदत', 'সাহায্য', 'உதவி', 'సహాయం']),
  e('consents', 'Consents', 'सहमति', ['consents', 'consent', 'sahamati', 'सहमति']),
  e('voice-order', 'Voice order', 'बोलकर ऑर्डर', ['voice order', 'bolkar order', 'bol ke order', 'बोलकर ऑर्डर', 'voice page']),
  e('referrals', 'Referrals', 'रेफरल', ['referrals', 'referral', 'रेफरल', 'dost ko bulao']),
  e('refills', 'Refills', 'रिफिल', ['refills', 'refill', 'रिफिल']),
  e('care-plan', 'Care plan', 'देखभाल योजना', ['care plan', 'dekhbhal', 'देखभाल योजना', 'केयर प्लान']),
  e('abha', 'ABHA health ID', 'ABHA हेल्थ आईडी', ['abha', 'abha id', 'health id', 'आभा', 'हेल्थ आईडी']),
  e('insurance', 'Insurance', 'बीमा', ['insurance', 'bima', 'बीमा', 'इंश्योरेंस']),
  e('settings', 'Settings', 'सेटिंग्स', ['settings', 'सेटिंग्स']),
  e('profile', 'Profile', 'प्रोफ़ाइल', ['profile', 'my profile', 'mera profile', 'प्रोफ़ाइल', 'मेरा प्रोफ़ाइल']),
  // ---- pharmacy ----
  e('ph-dashboard', 'Pharmacy dashboard', 'दुकान डैशबोर्ड', ['pharmacy dashboard', 'dukan dashboard', 'dashboard', 'डैशबोर्ड']),
  e('ph-requests', 'Medicine requests', 'दवा की माँग', ['medicine requests', 'incoming requests', 'requests', 'request', 'nayi request', 'request queue', 'माँग', 'दवा की माँग']),
  e('ph-orders', 'Pharmacy orders', 'दुकान के ऑर्डर', ['pharmacy orders', 'orders', 'order', 'ऑर्डर']),
  e('ph-inventory', 'Inventory', 'स्टॉक', ['inventory', 'stock', 'mera stock', 'स्टॉक', 'इन्वेंटरी', 'godam']),
  e('ph-inventory-add', 'Add medicine to stock', 'स्टॉक में दवाई जोड़ो', ['add inventory', 'add medicine', 'stock me dawai', 'dawai jodo', 'दवाई जोड़ो', 'स्टॉक जोड़ो']),
  e('ph-inventory-import', 'Import inventory', 'स्टॉक इम्पोर्ट', ['import inventory', 'csv import', 'stock import', 'इम्पोर्ट']),
  e('ph-customers', 'Customers', 'ग्राहक', ['customers', 'customer', 'grahak', 'ग्राहक', 'कस्टमर']),
  e('ph-assisted', 'Assisted ordering', 'सहायता ऑर्डर', ['assisted', 'assisted order', 'sahayata order', 'सहायता ऑर्डर', 'madad order']),
  e('ph-earnings', 'Earnings', 'कमाई', ['earnings', 'kamai', 'meri kamai', 'कमाई', 'पैसे']),
  e('ph-forecast', 'Demand forecast', 'माँग अनुमान', ['forecast', 'demand forecast', 'माँग अनुमान', 'फोरकास्ट']),
  e('ph-subscription', 'Subscription', 'सब्सक्रिप्शन', ['subscription', 'सब्सक्रिप्शन', 'plan']),
  e('ph-settings', 'Settings', 'सेटिंग्स', ['settings', 'pharmacy settings', 'सेटिंग्स']),
  // ---- doctor ----
  e('doc-dashboard', 'Doctor dashboard', 'डॉक्टर डैशबोर्ड', ['doctor dashboard', 'dashboard', 'डैशबोर्ड']),
  e('doc-appointments', 'Appointments', 'अपॉइंटमेंट', ['appointments', 'appointment', 'consult queue', 'मरीज़ कतार', 'अपॉइंटमेंट']),
  e('doc-patients', 'Patients', 'मरीज़', ['patients', 'patient', 'mareez', 'मरीज़', 'रोगी']),
  e('doc-prescriptions', 'Prescriptions', 'पर्चियाँ', ['prescriptions', 'prescription', 'parchi', 'पर्ची', 'प्रिस्क्रिप्शन']),
  e('doc-create-rx', 'Write prescription', 'नई पर्ची लिखो', ['write prescription', 'new prescription', 'nayi parchi', 'parchi likho', 'नई पर्ची', 'पर्ची लिखो']),
  e('doc-clinic-setup', 'My clinic', 'मेरा क्लिनिक', ['my clinic', 'clinic', 'clinic setup', 'मेरा क्लिनिक', 'क्लिनिक']),
  e('doc-subscription', 'Subscription', 'सब्सक्रिप्शन', ['subscription', 'सब्सक्रिप्शन', 'plan']),
  e('doc-settings', 'Settings', 'सेटिंग्स', ['settings', 'doctor settings', 'सेटिंग्स']),
  // ---- lab ----
  e('lab-dashboard', 'Lab dashboard', 'लैब डैशबोर्ड', ['lab dashboard', 'dashboard', 'डैशबोर्ड']),
  e('lab-tests', 'Lab tests', 'लैब टेस्ट सूची', ['lab tests', 'tests', 'test list', 'टेस्ट सूची', 'टेस्ट']),
  e('lab-settings', 'Settings', 'सेटिंग्स', ['settings', 'lab settings', 'सेटिंग्स']),
  // ---- delivery ----
  e('del-dashboard', 'My deliveries', 'मेरी डिलीवरी', ['deliveries', 'delivery', 'my deliveries', 'meri delivery', 'डिलीवरी', 'मेरी डिलीवरी']),
  e('del-orders', 'Delivery orders', 'डिलीवरी ऑर्डर', ['delivery orders', 'my orders', 'orders list', 'डिलीवरी ऑर्डर', 'मेरे ऑर्डर']),
  e('del-settings', 'Settings', 'सेटिंग्स', ['settings', 'delivery settings', 'सेटिंग्स']),
  // ---- asha panel ----
  e('asha-home', 'ASHA today', 'आशा आज का दिन', ['asha home', 'asha panel', 'aaj ka din', 'asha aaj', 'आशा पैनल', 'आज का दिन']),
  e('asha-village', 'My village', 'मेरा गाँव', ['mera gaon', 'my village', 'gaon', 'parivaar list', 'मेरा गाँव', 'गाँव']),
  e('asha-visit', 'Visit form', 'विज़िट फॉर्म', ['visit form', 'asha visit', 'visit shuru', 'विज़िट फॉर्म']),
  e('asha-danger', 'Danger check', 'खतरा जाँच', ['danger check', 'khatra jaanch', 'khatra check', 'खतरा जाँच']),
  e('asha-referral-new', 'Send referral', 'रेफरल भेजो', ['referral bhejo', 'send referral', 'naya referral', 'रेफरल भेजो']),
  e('asha-referrals', 'My referrals', 'मेरे रेफरल', ['mere referral', 'my referrals', 'asha referrals', 'मेरे रेफरल']),
  e('asha-followup', 'Follow-up list', 'फॉलो-अप सूची', ['follow up', 'followup', 'follow-up list', 'फॉलो-अप']),
  e('asha-settings', 'Settings', 'सेटिंग्स', ['settings', 'asha settings', 'सेटिंग्स']),
  // ---- admin ----
  e('admin-dashboard', 'Admin dashboard', 'एडमिन डैशबोर्ड', ['admin dashboard', 'dashboard', 'admin', 'एडमिन डैशबोर्ड']),
  e('admin-users', 'Users', 'यूज़र', ['users', 'user', 'यूज़र', 'उपयोगकर्ता']),
  e('admin-pharmacies', 'Pharmacies', 'फार्मेसी सूची', ['pharmacies', 'pharmacy list', 'फार्मेसी']),
  e('admin-medicines', 'Medicines', 'दवाई सूची', ['medicines', 'medicine list', 'दवाई सूची']),
  e('admin-orders', 'Orders', 'ऑर्डर', ['orders', 'order', 'ऑर्डर']),
  e('admin-coupons', 'Coupons', 'कूपन', ['coupons', 'coupon', 'कूपन']),
  e('admin-settlements', 'Settlements', 'सेटलमेंट', ['settlements', 'settlement', 'सेटलमेंट']),
  e('admin-fraud', 'Fraud', 'फ्रॉड', ['fraud', 'फ्रॉड', 'dhokha']),
  e('admin-support', 'Support queue', 'सहायता कतार', ['support', 'support queue', 'सहायता कतार', 'मदद']),
  e('admin-audit', 'Audit log', 'ऑडिट', ['audit', 'audit log', 'ऑडिट']),
  e('admin-analytics', 'Analytics', 'एनालिटिक्स', ['analytics', 'report', 'एनालिटिक्स']),
  e('admin-reviews', 'Reviews moderation', 'रिव्यू जाँच', ['reviews', 'review moderation', 'रिव्यू']),
  e('admin-verify', 'Verify partners', 'पार्टनर सत्यापन', ['verify', 'verify partners', 'verification', 'सत्यापन', 'जाँच']),
  e('admin-privacy', 'Privacy queue', 'गोपनीयता', ['privacy', 'privacy queue', 'गोपनीयता', 'प्राइवेसी']),
  e('admin-settings', 'Settings', 'सेटिंग्स', ['settings', 'admin settings', 'सेटिंग्स']),
  // ---- auth + public (open to everyone) ----
  e(undefined, 'Login', 'लॉगिन', ['login', 'log in', 'sign in', 'login karo', 'लॉगिन', 'লগইন', 'உள்நுழை', 'లాగిన్'], { authView: 'login' }),
  e(undefined, 'Register', 'रजिस्टर', ['register', 'sign up', 'naya account', 'account banao', 'रजिस्टर', 'नया अकाउंट'], { authView: 'register' }),
  e(undefined, 'Forgot password', 'पासवर्ड भूल गए', ['forgot password', 'password bhool', 'पासवर्ड भूल'], { authView: 'forgot' }),
  e('pharmacy-register', 'Register pharmacy', 'दुकान रजिस्टर', ['register pharmacy', 'pharmacy register', 'dukan register', 'दुकान रजिस्टर']),
  e(undefined, 'Home page', 'मुख्य पेज', ['website home', 'swasth home'], { path: '/' }),
  e(undefined, 'Medicines', 'दवाइयाँ', ['all medicines', 'medicine catalogue'], { path: '/medicines/all' }),
  e(undefined, 'Help page', 'मदद पेज', ['help page', 'madad page'], { path: '/help' }),
  e(undefined, 'Accessibility', 'सुगम्यता', ['accessibility'], { path: '/accessibility' }),
]

const OPEN_VERBS = [
  'kholo', 'khol do', 'khol', 'open', 'dikhao', 'dikha do', 'show', 'jao', 'jaana hai',
  'jana hai', 'le chalo', 'chalo', 'par jao', 'mein jao', 'me jao', 'page kholo',
  'screen kholo', 'please', 'zara', 'खोलो', 'खोल दो', 'दिखाओ', 'जाओ', 'ले चलो', 'कृपया',
  'उघडा', 'খুলুন', 'திற', 'తెరువు',
]

function stripOpenVerbs(text: string): string {
  let s = ` ${text} `
  for (const v of [...OPEN_VERBS].sort((a, b) => b.length - a.length)) {
    s = s.split(` ${v} `).join(' ')
  }
  return s.trim().replace(/\s+/g, ' ')
}

function containsPhrase(text: string, phrase: string): boolean {
  return text === phrase || text.includes(` ${phrase} `) || text.startsWith(`${phrase} `) || text.endsWith(` ${phrase}`)
}

/** Roles allowed to open an entry; null = everyone (auth/public). */
export function navEntryRoles(entry: NavEntry): readonly string[] | null {
  if (entry.authView || entry.path) return null
  if (!entry.view) return null
  // 'lab-orders' ViewKey is shared patient/lab (see routes.ts): both
  // roles may open it; buildViewPath lands each in its own shell.
  if (entry.view === 'lab-orders') return ['PATIENT', 'FAMILY_MEMBER', 'LAB_ADMIN', 'LAB_OPERATOR']
  const path = VIEW_PATHS[entry.view]
  return path ? allowedRolesForPath(path) : null
}

export interface NavResolution {
  entry: NavEntry
  /** True when the page exists but not for this role / signed-out user. */
  blocked: boolean
  /** Canonical path (for login ?next= when signed out). */
  path: string | null
}

/**
 * Resolve a spoken navigation command for a role. Returns null when no
 * page name was spoken at all. Ambiguous names (orders, appointments,
 * dashboard...) resolve to the speaker's own role page; a specific page
 * of another role resolves as blocked so the UI can explain.
 */
export function resolveVoiceNavigation(raw: string, role: string | null | undefined): NavResolution | null {
  const text = normalizeTranscript(raw)
  if (!text) return null
  const stripped = stripOpenVerbs(text)
  const candidates: { entry: NavEntry; aliasLen: number; allowed: boolean }[] = []
  for (const entry of VOICE_NAV_CATALOG) {
    let best = 0
    for (const alias of entry.aliases) {
      if (containsPhrase(text, alias) || (stripped && containsPhrase(stripped, alias))) {
        best = Math.max(best, alias.length)
      }
    }
    if (!best) continue
    const roles = navEntryRoles(entry)
    const allowed = roles === null || (!!role && roles.includes(role))
    candidates.push({ entry, aliasLen: best, allowed })
  }
  if (!candidates.length) return null
  const allowedCands = candidates.filter((c) => c.allowed).sort((a, b) => b.aliasLen - a.aliasLen)
  const blockedCands = candidates.filter((c) => !c.allowed).sort((a, b) => b.aliasLen - a.aliasLen)
  // A much more specific other-role page ("admin users" said by a patient)
  // must be explained as blocked, not silently swapped for a loose match.
  const pick =
    blockedCands.length && (!allowedCands.length || blockedCands[0].aliasLen > allowedCands[0].aliasLen + 4)
      ? blockedCands[0]
      : allowedCands[0] || blockedCands[0]
  const entry = pick.entry
  const path = entry.path ?? (entry.view ? VIEW_PATHS[entry.view]?.replace(/\/\[id\]$/, '') ?? null : null)
  return { entry, blocked: !pick.allowed, path }
}

// ---------------------------------------------------------------------------
// Selection / scroll / read / help / stop
// ---------------------------------------------------------------------------

const ORDINALS: Record<string, number> = {
  pehla: 1, pehli: 1, first: 1, '1st': 1, ek: 1, 'पहला': 1, 'पहली': 1, 'पहिले': 1,
  dusra: 2, dusri: 2, doosra: 2, second: 2, '2nd': 2, 'दूसरा': 2, 'दूसरी': 2,
  teesra: 3, teesri: 3, third: 3, '3rd': 3, 'तीसरा': 3, 'तीसरी': 3,
  chautha: 4, chauthi: 4, fourth: 4, '4th': 4, 'चौथा': 4,
  paanchwa: 5, paanchvi: 5, fifth: 5, '5th': 5, 'पाँचवाँ': 5, 'पांचवां': 5,
  chhatha: 6, sixth: 6, '6th': 6, 'छठा': 6,
  saatwa: 7, seventh: 7, '7th': 7, 'सातवाँ': 7,
  aathwa: 8, eighth: 8, '8th': 8, 'आठवाँ': 8,
  nauwa: 9, ninth: 9, '9th': 9, 'नौवाँ': 9,
  daswa: 10, tenth: 10, '10th': 10, 'दसवाँ': 10,
  aakhri: -1, last: -1, 'आखिरी': -1, 'अंतिम': -1,
}

export type VoiceCommand =
  | { kind: 'select-ordinal'; index: number } // 1-based; -1 = last
  | { kind: 'select-name'; name: string }
  | { kind: 'scroll'; direction: 'up' | 'down' }
  | { kind: 'read-page' }
  | { kind: 'read-form' }
  | { kind: 'repeat' }
  | { kind: 'stop-speaking' }
  | { kind: 'help' }
  | { kind: 'submit-form' }
  | { kind: 'fill-form'; field: string; value: string }
  | { kind: 'dictate'; value: string }

const SELECT_VERBS = ['select karo', 'select', 'chuno', 'choose', 'dabao', 'click karo', 'click', 'press karo', 'चुनो', 'दबाओ', 'सिलेक्ट करो']

export function parseVoiceCommand(raw: string): VoiceCommand | null {
  const text = normalizeTranscript(raw)
  if (!text) return null
  const tokens = text.split(' ')

  // Form fill first: its value may contain words other parsers would eat.
  const fill = parseFormFill(text)
  if (fill) return fill

  if (hasAny(text, ['form bhej do', 'form bhejo', 'form submit', 'submit karo', 'submit form', 'फॉर्म भेज दो', 'सबमिट करो']))
    return { kind: 'submit-form' }
  if (hasAny(text, ['form padho', 'form sunao', 'read form', 'form mein kya bhara', 'form me kya bhara', 'फॉर्म पढ़ो']))
    return { kind: 'read-form' }
  if (hasAny(text, ['page padho', 'screen padho', 'read page', 'read screen', 'screen par kya hai', 'page par kya hai', 'पेज पढ़ो', 'स्क्रीन पढ़ो']))
    return { kind: 'read-page' }
  if (hasAny(text, ['phir se bolo', 'dobara bolo', 'dobara sunao', 'repeat', 'say again', 'फिर से बोलो', 'दोबारा सुनाओ']))
    return { kind: 'repeat' }
  if (hasAny(text, ['chup karo', 'bolna band', 'stop speaking', 'stop talking', 'चुप करो', 'बोलना बंद']))
    return { kind: 'stop-speaking' }
  if (hasAny(text, ['kya bol sakte', 'kya kya kar sakte', 'what can i say', 'voice help', 'commands batao', 'क्या बोल सकते', 'मदद करो voice']))
    return { kind: 'help' }
  if (hasAny(text, ['neeche scroll', 'niche scroll', 'scroll down', 'aur neeche', 'neeche karo', 'नीचे स्क्रॉल', 'नीचे करो']))
    return { kind: 'scroll', direction: 'down' }
  if (hasAny(text, ['upar scroll', 'scroll up', 'aur upar', 'upar karo', 'ऊपर स्क्रॉल', 'ऊपर करो']))
    return { kind: 'scroll', direction: 'up' }

  // Ordinal selection: "pehla wala kholo", "dusra option select karo",
  // "number 3 wala", "3 number dabao".
  const numberMatch = text.match(/(?:number|no\.?|नंबर)\s*(\d{1,2})\b/) || text.match(/\b(\d{1,2})\s*(?:number|नंबर)\b/)
  const selectContext = hasAny(text, [...SELECT_VERBS, 'wala', 'wali', 'वाला', 'वाली', 'option', 'button', 'card', 'kholo', 'खोलो'])
  if (numberMatch && selectContext) {
    const n = parseInt(numberMatch[1], 10)
    if (n >= 1 && n <= 50) return { kind: 'select-ordinal', index: n }
  }
  for (const tok of tokens) {
    if (tok in ORDINALS && selectContext) return { kind: 'select-ordinal', index: ORDINALS[tok] }
  }

  // Named selection: "select <name>", "<name> select karo/dabao/chuno".
  for (const verb of [...SELECT_VERBS].sort((a, b) => b.length - a.length)) {
    if (text.startsWith(`${verb} `)) {
      const name = text.slice(verb.length).trim()
      if (name.length >= 2) return { kind: 'select-name', name }
    }
    if (text.endsWith(` ${verb}`)) {
      const name = text.slice(0, -verb.length).trim()
      if (name.length >= 2) return { kind: 'select-name', name }
    }
  }
  return null
}

function hasAny(text: string, phrases: string[]): boolean {
  return phrases.some((p) => containsPhrase(text, p))
}

/**
 * "<field> mein <value> likho/bharo", "fill <field> with <value>",
 * "write <value> in <field>", dictation "yeh likho <text>".
 * Field/value are returned as spoken (normalized); the UI matches the
 * field against visible labels and refuses sensitive fields.
 */
export function parseFormFill(text: string): VoiceCommand | null {
  const t = normalizeTranscript(text)
  let m = t.match(/^(.+?)\s+(?:mein|me|में)\s+(.+?)\s+(?:likho|likh do|bharo|bhar do|type karo|लिखो|लिख दो|भरो|भर दो)$/)
  if (m) return { kind: 'fill-form', field: m[1].trim(), value: m[2].trim() }
  m = t.match(/^fill\s+(.+?)\s+with\s+(.+)$/)
  if (m) return { kind: 'fill-form', field: m[1].trim(), value: m[2].trim() }
  m = t.match(/^write\s+(.+?)\s+in\s+(?:the\s+)?(.+?)(?:\s+field)?$/)
  if (m) return { kind: 'fill-form', field: m[2].trim(), value: m[1].trim() }
  m = t.match(/^(?:yeh likho|ye likho|type karo|dictate|यह लिखो)\s+(.+)$/)
  if (m) return { kind: 'dictate', value: m[1].trim() }
  return null
}

// ---------------------------------------------------------------------------
// Safety gates
// ---------------------------------------------------------------------------

/** Fields voice must never fill or read back. Pincode is NOT a PIN. */
export function isSensitiveField(opts: {
  type?: string | null
  name?: string | null
  label?: string | null
  autocomplete?: string | null
}): boolean {
  const type = (opts.type || '').toLowerCase()
  if (type === 'password' || type === 'file') return true
  const ac = (opts.autocomplete || '').toLowerCase()
  if (ac.includes('password') || ac === 'one-time-code' || ac.startsWith('cc-')) return true
  const hay = `${opts.name || ''} ${opts.label || ''}`.toLowerCase()
  if (/\b(password|passwd|otp|one[- ]time|cvv|cvc|card number|upi pin|atm pin)\b/.test(hay)) return true
  if (/\bpin\b/.test(hay) && !/pin\s?code|pincode/.test(hay)) return true
  return false
}

// \b is ASCII-only, so Devanagari alternatives sit outside the \b group.
const RISKY_LABEL =
  /\b(pay|payment|bhugtan|delete|hatao|remove|cancel order|cancel booking|approve|reject|refund|logout|sign out|settle|dispatch|mark delivered|verify and|accept order|reject order)\b|भुगतान|हटाओ/i
const PAYMENT_LABEL = /\b(pay|payment|bhugtan|pay now|proceed to pay)\b|भुगतान/i

/** Consequential action: needs an explicit spoken confirm first. */
export function isRiskyActionLabel(label: string): boolean {
  return RISKY_LABEL.test(label || '')
}

/** Payment is never completed by voice alone — tap required (hero rule). */
export function isPaymentActionLabel(label: string): boolean {
  return PAYMENT_LABEL.test(label || '')
}

// ---------------------------------------------------------------------------
// Action-type classification (report §9 item 12): order placement — COD
// included — must never execute on a single utterance. Classification is
// by ACTION TYPE from structural signals, not label regex alone:
//   1. explicit data-voice-action / data-action-type attribute (the
//      contract screens should adopt: "place-order", "payment", ...),
//   2. checkout context (view/pathname) + a submit/amount-bearing CTA,
//   3. order-placement label in en/hi as a fallback signal.
// Payment stays tap-only; order placement and risky actions require an
// explicit spoken/tapped confirm after readback.
// ---------------------------------------------------------------------------

export type VoiceActionType = 'order-placement' | 'payment' | 'risky' | 'selection'

export interface VoiceActionSignals {
  label?: string | null
  /** data-voice-action / data-action-type attribute value, if present. */
  actionType?: string | null
  isSubmit?: boolean
  inForm?: boolean
  view?: string | null
  pathname?: string | null
}

export interface VoiceActionDecision {
  type: VoiceActionType
  /** Must ask "shall I do this?" and wait for an explicit yes. */
  requiresConfirm: boolean
  /** Voice must not execute at all; the user taps it themselves. */
  tapOnly: boolean
}

const ORDER_PLACEMENT_LABEL =
  /\b(place order|confirm order|book order|order now|complete order|submit order|order karein|order karo|order kar do)\b|ऑर्डर करें|ऑर्डर करो|ऑर्डर पक्का/i
const AMOUNT_LABEL = /(₹|\brs\.?\s?\d|\binr\s?\d)/i

export function isOrderPlacementLabel(label: string): boolean {
  return ORDER_PLACEMENT_LABEL.test(label || '')
}

export function classifyVoiceAction(signals: VoiceActionSignals): VoiceActionDecision {
  const label = signals.label || ''
  const explicit = (signals.actionType || '').trim().toLowerCase()
  if (['place-order', 'order-placement', 'cod-order', 'checkout-place-order', 'book-order'].includes(explicit)) {
    return { type: 'order-placement', requiresConfirm: true, tapOnly: false }
  }
  if (['payment', 'pay', 'pay-now'].includes(explicit)) {
    return { type: 'payment', requiresConfirm: false, tapOnly: true }
  }
  if (['delete', 'approve', 'reject', 'cancel', 'refund', 'dispatch', 'risky'].includes(explicit)) {
    return { type: 'risky', requiresConfirm: true, tapOnly: false }
  }
  // A pay-labelled CTA stays tap-only even on the checkout screen
  // ("Pay and place order"); a COD place-order CTA has no pay wording
  // and falls through to the confirm gate below.
  if (isPaymentActionLabel(label)) {
    return { type: 'payment', requiresConfirm: false, tapOnly: true }
  }
  const inCheckout =
    signals.view === 'checkout' || /(^|\/)checkout(\/|$)/.test(signals.pathname || '')
  if (
    isOrderPlacementLabel(label) ||
    (inCheckout && (signals.isSubmit || AMOUNT_LABEL.test(label)))
  ) {
    return { type: 'order-placement', requiresConfirm: true, tapOnly: false }
  }
  if (isRiskyActionLabel(label)) {
    return { type: 'risky', requiresConfirm: true, tapOnly: false }
  }
  return { type: 'selection', requiresConfirm: false, tapOnly: false }
}

// ---------------------------------------------------------------------------
// Spoken lines (hi/en; other languages use the English line)
// ---------------------------------------------------------------------------

const hi = (lang: string) => lang === 'hi' || lang === 'mr'

export function openedLine(labelEn: string, labelHi: string, lang: string): string {
  return hi(lang) ? `${labelHi} खुल गया।` : `${labelEn} opened.`
}
export function blockedLine(labelEn: string, labelHi: string, lang: string, signedIn: boolean): string {
  if (!signedIn)
    return hi(lang)
      ? `${labelHi} के लिए पहले लॉगिन करना होगा। लॉगिन पेज खोल रहा हूँ।`
      : `Please log in first for ${labelEn}. Opening the login page.`
  return hi(lang)
    ? `${labelHi} आपके रोल के लिए नहीं है। अपने पेज का नाम बोलिए, या "क्या बोल सकते हैं" बोलिए।`
    : `${labelEn} is not available for your role. Say one of your pages, or say "what can I say".`
}
export function emergencyLine(lang: string): string {
  return hi(lang)
    ? 'यह आपातकाल लग रहा है। तुरंत 112 पर कॉल करें या पास के अस्पताल जाएँ। नीचे कॉल का बटन है।'
    : 'This sounds like an emergency. Call 112 now or go to the nearest hospital. The call button is below.'
}
export function listenErrorLine(error: ListenError, lang: string): string {
  const lines: Record<ListenError, [string, string]> = {
    unsupported: ['Voice is not available in this browser. Please type your command below, or use Chrome.', 'इस ब्राउज़र में आवाज़ उपलब्ध नहीं है। नीचे लिखकर कमांड दें, या Chrome इस्तेमाल करें।'],
    denied: ['Microphone permission was not given. Please allow the mic, or type your command below.', 'माइक की अनुमति नहीं मिली। माइक चालू करें, या नीचे लिखकर कमांड दें।'],
    'no-speech': ['I could not hear you. Tap the mic and speak again, or type below.', 'सुनाई नहीं दिया। माइक दबाकर फिर बोलिए, या नीचे लिखिए।'],
    network: ['Voice needs internet and the connection failed. Check your network, or type your command below.', 'आवाज़ के लिए इंटरनेट चाहिए और कनेक्शन नहीं मिला। नेटवर्क देखें, या नीचे लिखकर कमांड दें।'],
    aborted: ['Listening stopped. Tap the mic to speak again.', 'सुनना रुक गया। फिर बोलने के लिए माइक दबाइए।'],
    unknown: ['Something went wrong with voice. Please try again, or type below.', 'आवाज़ में कुछ गड़बड़ हुई। फिर कोशिश करें, या नीचे लिखिए।'],
  }
  const [en, hindi] = lines[error]
  return hi(lang) ? hindi : en
}
export function voiceHelpLine(role: string | null | undefined, lang: string): string {
  const examples: Record<string, [string, string]> = {
    patient: ['Say: "my orders", "cart kholo", "pehla wala kholo", "naam mein Ramesh likho", "page padho", "hindi mein bolo", or your need like "paracetamol chahiye".', 'बोलिए: "मेरा ऑर्डर", "कार्ट खोलो", "पहला वाला खोलो", "नाम में रमेश लिखो", "पेज पढ़ो", "english mein bolo", या अपनी ज़रूरत जैसे "पैरासिटामोल चाहिए"।'],
    pharmacy: ['Say: "requests kholo", "stock", "earnings", "pehla wala kholo", "page padho", "hindi mein bolo".', 'बोलिए: "रिक्वेस्ट खोलो", "स्टॉक", "कमाई", "पहला वाला खोलो", "पेज पढ़ो"।'],
    doctor: ['Say: "appointments kholo", "patients", "nayi parchi", "pehla wala kholo", "page padho".', 'बोलिए: "अपॉइंटमेंट खोलो", "मरीज़", "नई पर्ची", "पहला वाला खोलो", "पेज पढ़ो"।'],
    lab: ['Say: "lab orders kholo", "tests", "pehla wala kholo", "page padho".', 'बोलिए: "लैब ऑर्डर खोलो", "टेस्ट", "पहला वाला खोलो", "पेज पढ़ो"।'],
    delivery: ['Say: "meri delivery kholo", "pehla wala kholo", "page padho".', 'बोलिए: "मेरी डिलीवरी खोलो", "पहला वाला खोलो", "पेज पढ़ो"।'],
    admin: ['Say: "users kholo", "orders", "analytics", "pehla wala kholo", "page padho".', 'बोलिए: "यूज़र खोलो", "ऑर्डर", "एनालिटिक्स", "पहला वाला खोलो", "पेज पढ़ो"।'],
    guest: ['Say: "login kholo", "register", "hindi mein bolo", or your need like "paracetamol chahiye".', 'बोलिए: "लॉगिन खोलो", "रजिस्टर", "english mein bolo", या अपनी ज़रूरत जैसे "पैरासिटामोल चाहिए"।'],
  }
  const key =
    !role ? 'guest'
    : ['PATIENT', 'FAMILY_MEMBER'].includes(role) ? 'patient'
    : ['PHARMACY_ADMIN', 'PHARMACIST', 'ASHA_WORKER'].includes(role) ? 'pharmacy'
    : role === 'DOCTOR' ? 'doctor'
    : role === 'LAB_ADMIN' || role === 'LAB_OPERATOR' ? 'lab'
    : role === 'DELIVERY_PARTNER' ? 'delivery'
    : 'admin'
  const [en, hindi] = examples[key]
  return hi(lang) ? hindi : en
}
