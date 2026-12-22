// i18n: English-default, per-language chunks (90-day partition F; expanded to
// 13 enabled languages in the 10/10 languages phase — registry in
// ./i18n/registry.ts also lists all 22 scheduled languages for later).
//
// Dictionaries live in src/lib/i18n/<lang>.ts (human-editable source)
// and are loaded with dynamic import(), so the bundler emits one chunk
// per language and only the active language (+ hi/en fallback) is
// fetched — never all thirteen. Non-English packs load their GENERATED
// values-only form (src/lib/i18n/compact/<lang>.ts, keys aligned to
// the en order) to avoid shipping the same 4,245 keys in every chunk
// (audit item 43; regenerate with `bun run i18n:compact` after editing
// a pack — tests/unit/i18n-compact.test.ts guards against drift).
// translate() keeps its original synchronous API: it reads the loaded
// cache and falls back chosen -> Hindi -> English -> key, exactly as
// lang.betaNote promises in every pack ("some text may show in Hindi"). Callers that
// render (useT) trigger loadLanguage() and re-render on subscribeI18n().
//
// Core patient strings (./i18n/core-keys.ts) are translated in EVERY
// enabled language; the rest of a beta pack falls back to Hindi first
// (the betaNote promise — never silent English), then English. The app
// still OPENS in English by default (DEFAULT_LANG); that is separate
// from the beta fallback chain.
// Machine-drafted packs (te/kn/ml/gu/pa/or/as/ur + mr/bn/ta extensions)
// are flagged in their file headers and in the picker (lang.machineDraft)
// pending native-speaker review.
//
// LEGAL RULE: legal.* / privacy.* (and the medicine-substitute
// disclaimer) are NEVER machine-translated. translate() forces those
// keys to the Hindi text for every language except hi/en, even if a
// pack somehow contains them, until a human reviewer approves a
// translation (HUMAN_REVIEW_KEYS / isHumanReviewKey).
//
// Adding keys: add to en.ts + hi.ts (full parity), add core keys to every
// enabled pack, and update LANG_COVERAGE below —
// tests/unit/i18n.test.ts + i18n-languages.test.ts fail on drift.

import type { I18nLang } from './i18n/registry'
import { dict as enDict } from './i18n/en'
import { decodeCompactDict } from './i18n/compact-decode'

export type { I18nLang } from './i18n/registry'
export {
  LANGUAGE_REGISTRY,
  ENABLED_LANGUAGES,
  languageInfo,
  isEnabledLang,
  ENABLED_LANGUAGE_CODES,
  normalizePreferredLanguage,
  dirForLang,
  bcp47ForLang,
  voiceLocaleForLang,
  type LanguageInfo,
  type TextDirection,
} from './i18n/registry'
export { CORE_KEYS, isCoreKey, type CoreKey } from './i18n/core-keys'
export {
  formatNumber,
  formatCurrencyINR,
  formatDate,
  formatDateTime,
  formatRelativeTime,
} from './i18n/format'

type Dict = Record<string, string>

const EN_KEYS = Object.keys(enDict)

function compactLoader(load: () => Promise<{ values: string }>): () => Promise<{ dict: Dict }> {
  return () => load().then((mod) => ({ dict: decodeCompactDict(mod.values, EN_KEYS) }))
}

const loaders: Record<I18nLang, () => Promise<{ dict: Dict }>> = {
  hi: compactLoader(() => import('./i18n/compact/hi')),
  en: () => import('./i18n/en'),
  mr: compactLoader(() => import('./i18n/compact/mr')),
  bn: compactLoader(() => import('./i18n/compact/bn')),
  ta: compactLoader(() => import('./i18n/compact/ta')),
  te: compactLoader(() => import('./i18n/compact/te')),
  kn: compactLoader(() => import('./i18n/compact/kn')),
  ml: compactLoader(() => import('./i18n/compact/ml')),
  gu: compactLoader(() => import('./i18n/compact/gu')),
  pa: compactLoader(() => import('./i18n/compact/pa')),
  or: compactLoader(() => import('./i18n/compact/or')),
  as: compactLoader(() => import('./i18n/compact/as')),
  ur: compactLoader(() => import('./i18n/compact/ur')),
}

// English seeded statically (default language): translate() never returns a raw key on cold load.
const cache: Partial<Record<I18nLang, Dict>> = { en: enDict }
const inflight: Partial<Record<I18nLang, Promise<void>>> = {}
const listeners = new Set<() => void>()
let version = 0

export function subscribeI18n(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Monotonic counter bumped whenever a dictionary finishes loading. */
export function i18nVersion(): number {
  return version
}

export function isLanguageLoaded(lang: I18nLang): boolean {
  return !!cache[lang]
}

function loadOne(lang: I18nLang): Promise<void> {
  if (cache[lang]) return Promise.resolve()
  if (!inflight[lang]) {
    inflight[lang] = loaders[lang]()
      .then((mod) => {
        cache[lang] = mod.dict
        version += 1
        for (const listener of listeners) listener()
      })
      .catch(() => {
        // Chunk failed (offline first visit): translate() keeps falling
        // back to whatever is loaded / the key. Allow a later retry.
        delete inflight[lang]
      })
  }
  return inflight[lang]
}

/**
 * Load the active language plus the Hindi/English fallback chain.
 * en loads only en; hi loads hi+en; every other language loads itself
 * + hi + en (beta packs are partial, so the fallback must be present).
 * No other language pack is ever fetched.
 */
export function loadLanguage(lang: I18nLang): Promise<void> {
  const needed: I18nLang[] =
    lang === 'en' ? ['en'] : lang === 'hi' ? ['hi', 'en'] : [lang, 'hi', 'en']
  return Promise.all(needed.map(loadOne)).then(() => undefined)
}

/**
 * English default (papa): app and web open in English; language toggle selects any of 13 languages. The zustand store
 * (src/store/app-store.ts) initialises `lang: 'hi'`; the topbar applies
 * this default for patient/family roles until the user makes an explicit
 * language choice (first-launch chooser / top picker).
 */
export const DEFAULT_LANG: I18nLang = 'en'

/** localStorage flag: user has explicitly chosen a language. */
export const LANG_CHOSEN_KEY = 'swasth-lang-chosen'

/**
 * Keys that must stay in Hindi until a human reviewer approves a
 * translation — legal/privacy text and the substitute disclaimer.
 * Machine drafts must never be final for these.
 */
export const HUMAN_REVIEW_PREFIXES = ['legal.', 'privacy.'] as const
export const HUMAN_REVIEW_KEYS: ReadonlySet<string> = new Set([
  'med.substitutes.disclaimer',
  'med.substitutes.insufficientData',
  'med.substitutes.relatedNote',
])

export function isHumanReviewKey(key: string): boolean {
  return HUMAN_REVIEW_KEYS.has(key) || HUMAN_REVIEW_PREFIXES.some((p) => key.startsWith(p))
}

/**
 * Keys translate() forcibly renders in Hindi for beta languages.
 * legal.* + the substitute disclaimer: no beta pack may show a machine
 * draft. privacy.* translations already shipped in mr/bn/ta in earlier
 * phases stay visible (flagged for human-review verification), but new
 * packs must not add them — tests/unit/i18n-languages.test.ts enforces
 * that, and they fall back to Hindi there.
 */
export function isLegalFallbackKey(key: string): boolean {
  return key.startsWith('legal.') || HUMAN_REVIEW_KEYS.has(key)
}

/**
 * Translated-key counts per language, for honest beta labelling in
 * pickers. Static (the dicts are lazy chunks now); guarded against drift
 * by tests/unit/i18n.test.ts. Update when adding keys.
 * `machineDraft: true` = pack (or its newest extension) awaits
 * native-speaker review; the picker says so in the user's language.
 */
export const LANG_COVERAGE: Record<
  I18nLang,
  { translated: number; total: number; beta: boolean; machineDraft: boolean }
> = {
  hi: { translated: 4491, total: 4491, beta: false, machineDraft: false },
  en: { translated: 4491, total: 4491, beta: false, machineDraft: false },
  mr: { translated: 1398, total: 4491, beta: true, machineDraft: true },
  bn: { translated: 1398, total: 4491, beta: true, machineDraft: true },
  ta: { translated: 1398, total: 4491, beta: true, machineDraft: true },
  te: { translated: 298, total: 4491, beta: true, machineDraft: true },
  kn: { translated: 298, total: 4491, beta: true, machineDraft: true },
  ml: { translated: 298, total: 4491, beta: true, machineDraft: true },
  gu: { translated: 298, total: 4491, beta: true, machineDraft: true },
  pa: { translated: 298, total: 4491, beta: true, machineDraft: true },
  or: { translated: 298, total: 4491, beta: true, machineDraft: true },
  as: { translated: 488, total: 4491, beta: true, machineDraft: true },
  ur: { translated: 298, total: 4491, beta: true, machineDraft: true },
}

export function translate(lang: I18nLang, key: string, vars?: Record<string, string | number>): string {
  // Fallback chain: chosen -> Hindi -> English -> key for every
  // language (en: en -> hi; hi: hi -> en; beta: chosen -> hi -> en).
  // This matches lang.betaNote ("some text may show in Hindi") in all
  // 13 packs; the earlier English-first chain silently broke that
  // promise (report item 24). Legal/human-review keys additionally
  // skip the chosen beta pack entirely and always show Hindi until
  // human-approved — see header.
  // Before the chunk lands this returns the fallback/key; useT re-renders
  // on load, so the settled UI always shows the real string.
  const chosen = lang !== 'hi' && lang !== 'en' && isLegalFallbackKey(key) ? undefined : cache[lang]?.[key]
  // English never falls through to Hindi (a cached Hindi pack from an
  // earlier language switch used to hijack every English string).
  let s =
    chosen ??
    (lang === 'en' ? undefined : cache.hi?.[key]) ??
    cache.en?.[key] ??
    key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}
