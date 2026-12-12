// i18n: Hindi-first, per-language chunks (90-day partition F).
//
// Dictionaries live in src/lib/i18n/<lang>.ts and are loaded with dynamic
// import(), so the bundler emits one chunk per language and only the
// active language (+ hi/en fallback) is fetched — not all five.
// translate() keeps its original synchronous API: it reads the loaded
// cache and falls back chosen -> Hindi -> English -> key. Callers that
// render (useT) trigger loadLanguage() and re-render on subscribeI18n().
//
// Adding keys: add to en.ts + hi.ts (full parity), translate core flows
// in mr/bn/ta when possible, and update LANG_COVERAGE below —
// tests/unit/i18n.test.ts fails if the counts drift from the dict files.

export type I18nLang = 'en' | 'hi' | 'mr' | 'bn' | 'ta'

type Dict = Record<string, string>

const loaders: Record<I18nLang, () => Promise<{ dict: Dict }>> = {
  en: () => import('./i18n/en'),
  hi: () => import('./i18n/hi'),
  mr: () => import('./i18n/mr'),
  bn: () => import('./i18n/bn'),
  ta: () => import('./i18n/ta'),
}

const cache: Partial<Record<I18nLang, Dict>> = {}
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
 * en loads only en; hi loads hi+en; mr/bn/ta load themselves + hi + en
 * (beta dicts are partial, so the fallback must be present). The other
 * beta dictionaries are never fetched.
 */
export function loadLanguage(lang: I18nLang): Promise<void> {
  const needed: I18nLang[] =
    lang === 'en' ? ['en'] : lang === 'hi' ? ['hi', 'en'] : [lang, 'hi', 'en']
  return Promise.all(needed.map(loadOne)).then(() => undefined)
}

/**
 * Hindi-first: the patient surface defaults to Hindi. The zustand store
 * (src/store/app-store.ts) initialises `lang: 'hi'`; the topbar applies
 * this default for patient/family roles until the user makes an explicit
 * language choice.
 */
export const DEFAULT_LANG: I18nLang = 'hi'

/**
 * Translated-key counts per language, for honest beta labelling in
 * pickers. Static (the dicts are lazy chunks now); guarded against drift
 * by tests/unit/i18n.test.ts. Update when adding keys.
 */
export const LANG_COVERAGE: Record<I18nLang, { translated: number; total: number; beta: boolean }> = {
  en: { translated: 1781, total: 1781, beta: false },
  hi: { translated: 1781, total: 1781, beta: false },
  mr: { translated: 1338, total: 1781, beta: true },
  bn: { translated: 1338, total: 1781, beta: true },
  ta: { translated: 1338, total: 1781, beta: true },
}

export function translate(lang: I18nLang, key: string, vars?: Record<string, string | number>): string {
  // Hindi-first fallback chain: chosen language -> Hindi -> English -> key.
  // (mr/bn/ta are beta: untranslated strings show in Hindi, not English.)
  // Before the chunk lands this returns the fallback/key; useT re-renders
  // on load, so the settled UI always shows the real string.
  let s = cache[lang]?.[key] ?? cache.hi?.[key] ?? cache.en?.[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replace(`{${k}}`, String(v))
    }
  }
  return s
}
