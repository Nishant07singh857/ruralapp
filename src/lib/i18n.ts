// i18n: English-default, per-language chunks (90-day partition F; expanded to
// 13 enabled languages in the 10/10 languages phase — registry in
// ./i18n/registry.ts also lists all 22 scheduled languages for later).
//
// Dictionaries live in src/lib/i18n/<lang>.ts (human-editable source)
// and are loaded with dynamic import(), so the bundler emits one chunk
// per language and only the active language (+ hi/en fallback) is
// fetched — never all thirteen. Non-English packs load their GENERATED
// values-only form (src/lib/i18n/compact/<lang>.ts, aligned to the
// core-first key order: en-core keys, then en-rest-keys) to avoid
// shipping the same 4,493 keys in every chunk (audit item 43;
// regenerate with `bun run i18n:compact` after editing a pack —
// tests/unit/i18n-compact.test.ts guards against drift). Full English
// is en-core (static) + compact/en-rest (non-core values only), so
// core keys/values never ship twice; the source en.ts/hi.ts packs
// remain for server-side imports only.
// translate() keeps its original synchronous API: it reads the loaded
// cache and falls back chosen -> Hindi -> English -> key, exactly as
// lang.betaNote promises in every pack ("some text may show in Hindi"). Callers that
// render (useT) trigger loadLanguage() and re-render on subscribeI18n().
//
// Core patient strings (./i18n/core-keys.ts) are translated in EVERY
// enabled language; the rest of a beta pack falls back to Hindi first
// (the betaNote promise — never silent English), then English. First
// visit (no explicit choice stored) is always English, whatever the
// browser language (owner rule 2026-12-24)
// (firstVisitLang below); an explicit choice always wins. Owner rule
// 2026-12-24: default stays English — browser language never
// auto-switches; Hindi is chosen manually via the selector.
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
import { dict as enCore } from './i18n/en-core'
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
  isBetaLang,
  renderedLangForChoice,
  voiceLocaleForLang,
  type LanguageInfo,
  type TextDirection,
} from './i18n/registry'
export { CORE_KEYS, isCoreKey, type CoreKey } from './i18n/core-keys'
export {
  formatNumber,
  formatCurrencyINR,
  formatPaiseINR,
  formatDate,
  formatDateTime,
  formatRelativeTime,
  pluralCategory,
  pickPluralForm,
} from './i18n/format'
import { formatNumber as formatNumberIntl, pluralCategory } from './i18n/format'

type Dict = Record<string, string>

// English core subset (public + auth namespaces, GENERATED en-core.ts)
// is the only dictionary seeded statically. The full 4,491-key en pack
// used to lazy-load as one chunk repeating every core value, and the
// compact key index repeated every core key. Now compact packs align
// core-first — [Object.keys(enCore), ...restKeys] — so the only key
// chunk is compact/en-rest-keys.ts (non-core keys, fetched with the
// first compact pack), and full English is enCore + the values-only
// compact/en-rest.ts decoded against those rest keys.
function compactLoader(load: () => Promise<{ values: string }>): () => Promise<{ dict: Dict }> {
  return () =>
    Promise.all([load(), import('./i18n/compact/en-rest-keys')]).then(([mod, keyMod]) => ({
      dict: decodeCompactDict(mod.values, [
        ...Object.keys(enCore),
        ...keyMod.keys.split('\n'),
      ]),
    }))
}

const loaders: Record<I18nLang, () => Promise<{ dict: Dict }>> = {
  hi: compactLoader(() => import('./i18n/compact/hi')),
  en: () =>
    Promise.all([
      import('./i18n/compact/en-rest'),
      import('./i18n/compact/en-rest-keys'),
    ]).then(([mod, keyMod]) => ({
      dict: { ...enCore, ...decodeCompactDict(mod.values, keyMod.keys.split('\n')) },
    })),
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

// English core seeded statically (default language): public/auth
// surfaces never return a raw key on cold load. `loaded` tracks packs
// whose FULL dictionary has landed — en starts core-only, so cache
// presence alone no longer means "fully loaded" for it.
const cache: Partial<Record<I18nLang, Dict>> = { en: enCore }

/**
 * Seed an extra English subset into the cache (legal dialog chunk,
 * 2026-12-24 perf): legal/privacy copy no longer ships in the static
 * en-core seed every public/auth page downloads; the lazy legal
 * dialog carries its generated legal-en.ts subset and seeds it here
 * on module load, so it renders synchronously with no raw-key flash.
 * Existing cache values win (full pack, once loaded, is identical).
 */
export function seedEnglishDict(dict: Dict): void {
  cache.en = { ...dict, ...cache.en }
}

/**
 * Seed a server-rendered language subset (fix round 4): when the
 * swasth-lang cookie says Hindi, the server renders public/auth in
 * Hindi and ships only the public/auth/legal subset with the page,
 * so the first paint is already Hindi — no English flash while the
 * full compact pack downloads. The subset merges under any fuller
 * pack already cached and does NOT mark the language loaded: the
 * full pack still lazy-loads for the signed-in panels.
 */
export function seedLanguageDict(lang: I18nLang, dict: Dict): void {
  cache[lang] = { ...dict, ...cache[lang] }
}
const loaded = new Set<I18nLang>()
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
  // en is always usable (core seed); others once their pack lands.
  return lang === 'en' || loaded.has(lang)
}

function loadOne(lang: I18nLang): Promise<void> {
  if (loaded.has(lang)) return Promise.resolve()
  if (!inflight[lang]) {
    inflight[lang] = loaders[lang]()
      .then((mod) => {
        // en merges over the core seed (same values, wider key set).
        cache[lang] = lang === 'en' ? { ...enCore, ...mod.dict } : mod.dict
        loaded.add(lang)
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
 * en alone fetches nothing (the static core seed covers public/auth;
 * the full pack arrives via loadFullEnglish() in the signed-in shell
 * or translate()'s core-miss self-heal). hi loads hi + full en; every
 * other language loads itself + hi + full en (beta packs are partial,
 * so the complete fallback must be present). No other language pack
 * is ever fetched.
 */
export function loadLanguage(lang: I18nLang): Promise<void> {
  if (lang === 'en') return Promise.resolve()
  const needed: I18nLang[] = lang === 'hi' ? ['hi', 'en'] : [lang, 'hi', 'en']
  return Promise.all(needed.map(loadOne)).then(() => undefined)
}

/**
 * Fetch the full English dictionary (signed-in app namespaces).
 * AppShell calls this once a session exists; public/auth pages never
 * pay for it.
 */
export function loadFullEnglish(): Promise<void> {
  return loadOne('en')
}

/**
 * Fallback default when nothing else says otherwise (SSR, no browser
 * language signal). The selector pill on public/auth chrome and the
 * panel topbar (components/app/common/language-menu.tsx) lets the
 * user pick any of the 13 enabled languages before login; the choice
 * persists via LANG_CHOSEN_KEY + the zustand store.
 */
export const DEFAULT_LANG: I18nLang = 'en'

/**
 * First-visit language. Owner rule (2026-12-24): "default English
 * rahega" — the app always opens in English when no explicit choice
 * is stored, whatever the browser language (a Hindi browser must NOT
 * auto-switch to Hindi; this reverses the audit-P0 Hindi-browser
 * auto-default). The language selector stays visible on public/auth
 * chrome and the panel topbar so Hindi can be chosen manually before
 * login, and that explicit choice persists (LANG_CHOSEN_KEY).
 * Applied client-side after hydration (store merge), so SSR HTML and
 * the first client render always match — no hydration mismatch. The
 * languages parameter is kept for call-site compatibility and is
 * deliberately ignored.
 */
export function firstVisitLang(_languages?: readonly string[] | undefined): I18nLang {
  return DEFAULT_LANG
}

/** localStorage flag: user has explicitly chosen a language. */
export const LANG_CHOSEN_KEY = 'swasth-lang-chosen'

/** Cookie mirroring the explicit language choice so the SERVER can
 *  render the chosen language on first paint (fix round 4: Hindi
 *  pages flashed English for 1-2s while the client swapped). Only an
 *  explicit choice writes it — no cookie means English default. */
export const LANG_COOKIE = 'swasth-lang'

/** Persist the explicit choice to the cookie (client only). */
export function writeLangCookie(code: string): void {
  try {
    document.cookie = `${LANG_COOKIE}=${encodeURIComponent(code)}; path=/; max-age=${365 * 24 * 60 * 60}; samesite=lax`
  } catch {
    // cookies unavailable: localStorage choice still applies client-side
  }
}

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
  hi: { translated: 4690, total: 4690, beta: false, machineDraft: false },
  en: { translated: 4690, total: 4690, beta: false, machineDraft: false },
  mr: { translated: 1398, total: 4690, beta: true, machineDraft: true },
  bn: { translated: 1398, total: 4690, beta: true, machineDraft: true },
  ta: { translated: 1398, total: 4690, beta: true, machineDraft: true },
  te: { translated: 298, total: 4690, beta: true, machineDraft: true },
  kn: { translated: 298, total: 4690, beta: true, machineDraft: true },
  ml: { translated: 298, total: 4690, beta: true, machineDraft: true },
  gu: { translated: 298, total: 4690, beta: true, machineDraft: true },
  pa: { translated: 298, total: 4690, beta: true, machineDraft: true },
  or: { translated: 298, total: 4690, beta: true, machineDraft: true },
  as: { translated: 496, total: 4690, beta: true, machineDraft: true },
  ur: { translated: 298, total: 4690, beta: true, machineDraft: true },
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
  if (s === key && key.includes('.') && !loaded.has('en') && typeof window !== 'undefined') {
    // Core-miss self-heal: a namespace outside the static en core was
    // rendered before the full pack landed. Fetch it once; useT
    // re-renders on subscribeI18n when it arrives. (Server renders
    // only core surfaces, so no fetch is triggered there.)
    void loadOne('en')
  }
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}

/**
 * Plural-aware translate (audit D-8: no more "item(s)" / "1 bookings").
 *
 * Dictionary convention: for a base key `foo.bar` taking {count}, add
 * `foo.bar.one` and `foo.bar.other` (en + hi; beta packs may add their
 * own). Resolution walks the same fallback chain as translate()
 * (chosen -> Hindi -> English), and inside each language tries
 * `.<category>` (Intl.PluralRules), then `.other`, then the legacy
 * `One` suffix (lab.todayBookingsValueOne predates this helper), then
 * the base key. Language-first ordering means a beta pack's own base
 * string beats a Hindi plural form — native copy over borrowed grammar.
 * The count (and a numeric {n}) is digit-localized via Intl (D-7).
 */
export function translatePlural(
  lang: I18nLang,
  key: string,
  count: number,
  vars?: Record<string, string | number>,
): string {
  const category = pluralCategory(lang, count)
  const candidates = [
    `${key}.${category}`,
    `${key}.other`,
    ...(category === 'one' ? [`${key}One`] : []),
    key,
  ].filter((c, i, all) => all.indexOf(c) === i)
  const chain: I18nLang[] =
    lang === 'en' ? ['en'] : lang === 'hi' ? ['hi', 'en'] : [lang, 'hi', 'en']
  const merged: Record<string, string | number> = { count, ...vars }
  for (const name of ['count', 'n', 'days'] as const) {
    if (typeof merged[name] === 'number') {
      merged[name] = formatNumberIntl(lang, merged[name] as number)
    }
  }
  for (const chainLang of chain) {
    // Legal/human-review keys never render from a beta pack (see header).
    if (chainLang !== 'hi' && chainLang !== 'en' && isLegalFallbackKey(key)) continue
    const dict = cache[chainLang]
    if (!dict) continue
    for (const candidate of candidates) {
      if (candidate in dict) return translate(chainLang, candidate, merged)
    }
  }
  // Nothing loaded yet (core-only English, chunk in flight): translate()
  // triggers the self-heal fetch and useT re-renders when it lands.
  return translate(lang, key, merged)
}
