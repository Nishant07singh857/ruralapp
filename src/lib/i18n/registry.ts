// Language registry (10/10 languages phase).
//
// Papa's core principle: "jo insan ko app nhi chalne aata hai unke liye
// hai" — the picker must pass a zero-learning test for low-literacy /
// elderly users: native-script name in BIG type + a script glyph "picture"
// + a speaker button that speaks the language name aloud. The registry
// carries everything that UI needs (nativeName, glyph, dir, voiceLocale).
//
// All 22 scheduled languages of India (Eighth Schedule) + English are
// registered here. `enabled: true` languages have a dictionary pack in
// src/lib/i18n/<code>.ts and appear in the picker today (13). To enable
// another scheduled language later: add its pack file, flip `enabled`,
// add one loader line in ../i18n.ts and update LANG_COVERAGE — no UI
// changes needed (picker/chooser render from this registry).
//
// dir: Urdu, Kashmiri and Sindhi (Arabic script in India) are RTL; the
// rest are LTR. html dir/lang are synced from here (html-lang-sync.tsx).
// voiceLocale: BCP-47 tag for speechSynthesis / speech recognition;
// null where platforms effectively have no voice yet (UI hides audio
// gracefully and recognition falls back to Hindi).

export type TextDirection = 'ltr' | 'rtl'

export interface LanguageInfo {
  /** ISO 639 code used as the app language key, e.g. 'hi'. */
  code: string
  /** Name in its own script, shown big in the picker. */
  nativeName: string
  englishName: string
  /** One big script glyph used as a picture-like tile marker. */
  glyph: string
  script: string
  dir: TextDirection
  /** BCP-47 locale for Intl number/date formatting. */
  bcp47: string
  /** BCP-47 locale for speech synthesis/recognition, or null. */
  voiceLocale: string | null
  /** Eighth-Schedule language of India. */
  scheduled: boolean
  /** Has a dictionary pack and appears in the picker. */
  enabled: boolean
}

export const LANGUAGE_REGISTRY: readonly LanguageInfo[] = [
  // --- Enabled today (13): Hindi-first order for the picker ---
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', glyph: 'अ', script: 'Devanagari', dir: 'ltr', bcp47: 'hi-IN', voiceLocale: 'hi-IN', scheduled: true, enabled: true },
  { code: 'en', nativeName: 'English', englishName: 'English', glyph: 'A', script: 'Latin', dir: 'ltr', bcp47: 'en-IN', voiceLocale: 'en-IN', scheduled: false, enabled: true },
  { code: 'mr', nativeName: 'मराठी', englishName: 'Marathi', glyph: 'म', script: 'Devanagari', dir: 'ltr', bcp47: 'mr-IN', voiceLocale: 'mr-IN', scheduled: true, enabled: true },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', glyph: 'অ', script: 'Bengali', dir: 'ltr', bcp47: 'bn-IN', voiceLocale: 'bn-IN', scheduled: true, enabled: true },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil', glyph: 'அ', script: 'Tamil', dir: 'ltr', bcp47: 'ta-IN', voiceLocale: 'ta-IN', scheduled: true, enabled: true },
  { code: 'te', nativeName: 'తెలుగు', englishName: 'Telugu', glyph: 'అ', script: 'Telugu', dir: 'ltr', bcp47: 'te-IN', voiceLocale: 'te-IN', scheduled: true, enabled: true },
  { code: 'kn', nativeName: 'ಕನ್ನಡ', englishName: 'Kannada', glyph: 'ಅ', script: 'Kannada', dir: 'ltr', bcp47: 'kn-IN', voiceLocale: 'kn-IN', scheduled: true, enabled: true },
  { code: 'ml', nativeName: 'മലയാളം', englishName: 'Malayalam', glyph: 'അ', script: 'Malayalam', dir: 'ltr', bcp47: 'ml-IN', voiceLocale: 'ml-IN', scheduled: true, enabled: true },
  { code: 'gu', nativeName: 'ગુજરાતી', englishName: 'Gujarati', glyph: 'અ', script: 'Gujarati', dir: 'ltr', bcp47: 'gu-IN', voiceLocale: 'gu-IN', scheduled: true, enabled: true },
  { code: 'pa', nativeName: 'ਪੰਜਾਬੀ', englishName: 'Punjabi', glyph: 'ਅ', script: 'Gurmukhi', dir: 'ltr', bcp47: 'pa-IN', voiceLocale: 'pa-IN', scheduled: true, enabled: true },
  { code: 'or', nativeName: 'ଓଡ଼ିଆ', englishName: 'Odia', glyph: 'ଅ', script: 'Odia', dir: 'ltr', bcp47: 'or-IN', voiceLocale: 'or-IN', scheduled: true, enabled: true },
  { code: 'as', nativeName: 'অসমীয়া', englishName: 'Assamese', glyph: 'অ', script: 'Bengali-Assamese', dir: 'ltr', bcp47: 'as-IN', voiceLocale: 'as-IN', scheduled: true, enabled: true },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', glyph: 'ا', script: 'Nastaliq (Arabic)', dir: 'rtl', bcp47: 'ur-IN', voiceLocale: 'ur-IN', scheduled: true, enabled: true },
  // --- Remaining scheduled languages: architecture-ready, not yet enabled ---
  { code: 'brx', nativeName: 'बड़ो', englishName: 'Bodo', glyph: 'ब', script: 'Devanagari', dir: 'ltr', bcp47: 'brx-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'doi', nativeName: 'डोगरी', englishName: 'Dogri', glyph: 'ड', script: 'Devanagari', dir: 'ltr', bcp47: 'doi-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'ks', nativeName: 'کٔشیر', englishName: 'Kashmiri', glyph: 'ک', script: 'Nastaliq (Arabic)', dir: 'rtl', bcp47: 'ks-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'kok', nativeName: 'कोंकणी', englishName: 'Konkani', glyph: 'क', script: 'Devanagari', dir: 'ltr', bcp47: 'kok-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'mai', nativeName: 'मैथिली', englishName: 'Maithili', glyph: 'म', script: 'Devanagari', dir: 'ltr', bcp47: 'mai-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'mni', nativeName: 'মৈতৈলোন্', englishName: 'Manipuri', glyph: 'ম', script: 'Meitei Mayek / Bengali', dir: 'ltr', bcp47: 'mni-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'ne', nativeName: 'नेपाली', englishName: 'Nepali', glyph: 'न', script: 'Devanagari', dir: 'ltr', bcp47: 'ne-IN', voiceLocale: 'ne-NP', scheduled: true, enabled: false },
  { code: 'sa', nativeName: 'संस्कृतम्', englishName: 'Sanskrit', glyph: 'स', script: 'Devanagari', dir: 'ltr', bcp47: 'sa-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'sat', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', englishName: 'Santali', glyph: 'ᱥ', script: 'Ol Chiki', dir: 'ltr', bcp47: 'sat-IN', voiceLocale: null, scheduled: true, enabled: false },
  { code: 'sd', nativeName: 'سنڌي', englishName: 'Sindhi', glyph: 'س', script: 'Arabic', dir: 'rtl', bcp47: 'sd-IN', voiceLocale: null, scheduled: true, enabled: false },
] as const

/** Language codes with a shipped dictionary pack (picker-visible). */
export type I18nLang =
  | 'hi' | 'en' | 'mr' | 'bn' | 'ta' | 'te' | 'kn' | 'ml' | 'gu' | 'pa' | 'or' | 'as' | 'ur'

export const ENABLED_LANGUAGES: readonly LanguageInfo[] = LANGUAGE_REGISTRY.filter((l) => l.enabled)

const BY_CODE = new Map(LANGUAGE_REGISTRY.map((l) => [l.code, l]))

export function languageInfo(code: string): LanguageInfo | undefined {
  return BY_CODE.get(code)
}

export function isEnabledLang(code: string): code is I18nLang {
  return BY_CODE.get(code)?.enabled === true
}

/** All 13 enabled language codes, picker order. Server-side source of truth. */
export const ENABLED_LANGUAGE_CODES: readonly I18nLang[] = ENABLED_LANGUAGES.map(
  (l) => l.code as I18nLang,
)

/**
 * Normalise a client-supplied preferredLanguage to an enabled code, or
 * undefined when absent/invalid (caller keeps the stored value / default).
 * Final-audit F1: profile/register used to accept only hi/en and silently
 * drop mr/ur/etc. — every server path must go through this instead.
 */
export function normalizePreferredLanguage(value: unknown): I18nLang | undefined {
  if (typeof value !== 'string') return undefined
  const code = value.trim().toLowerCase()
  return isEnabledLang(code) ? code : undefined
}

export function dirForLang(code: string): TextDirection {
  return BY_CODE.get(code)?.dir ?? 'ltr'
}

export function bcp47ForLang(code: string): string {
  return BY_CODE.get(code)?.bcp47 ?? 'hi-IN'
}

/**
 * Language the page is actually rendered in (re-audit 7, WCAG 3.1.1).
 * Only English and Hindi have full-parity packs; every beta pack is a
 * core subset whose remaining strings fall back to Hindi, so a beta
 * page is majority Hindi. Declaring <html lang="ur-IN" dir="rtl">
 * over that Hindi body misleads screen readers and mirrors the whole
 * layout around text that is not Urdu. Until a beta pack reaches
 * full parity its rendered language is Hindi (ltr); the chosen beta
 * language still shows in the picker, its translated core strings,
 * and the visible beta notice (lang.betaNote, tagged with its own
 * lang/dir). Flip a code to full parity here when its pack completes.
 */
export const FULL_PARITY_LANGS: ReadonlySet<string> = new Set(['en', 'hi'])

export function isBetaLang(code: string): boolean {
  return isEnabledLang(code) && !FULL_PARITY_LANGS.has(code)
}

export function renderedLangForChoice(code: string): I18nLang {
  return code === 'en' || code === 'hi' ? code : 'hi'
}

/** Speech locale for TTS/STT; Hindi fallback where no voice exists. */
export function voiceLocaleForLang(code: string): string {
  return BY_CODE.get(code)?.voiceLocale ?? 'hi-IN'
}
