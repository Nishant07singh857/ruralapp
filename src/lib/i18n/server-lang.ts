// Server-side chosen-language resolution (fix round 4; beta honesty
// re-audit 7).
//
// The explicit language choice is mirrored to the swasth-lang cookie
// (writeLangCookie in ../i18n.ts) so public/auth pages render in the
// chosen language on the FIRST paint instead of flashing English
// while the client store rehydrates and the pack downloads. No
// cookie = English default (owner rule 2026-12-24) — the browser
// language is never consulted.
//
// Beta languages (every enabled pack except en/hi) server-render
// their translated subset merged OVER the Hindi subset: the settled
// client UI is beta core strings + Hindi fallback, so the SSR HTML
// must already be exactly that — previously beta SSR was English
// under <html lang="ur-IN" dir="rtl">, then swapped to a Hindi body
// after hydration (re-audit 7). Legal/human-review keys always come
// from Hindi, never from a beta pack (../i18n.ts rule). The merged
// dict is seeded under the beta code, so translate() finds the Hindi
// fallback in-cache and no second subset ships. <html lang/dir>
// declare the rendered (majority) language — Hindi/ltr for beta —
// via renderedLangForChoice in registry.ts; the picker still shows
// the chosen beta language and a visible beta notice rides the
// public/auth chrome.
import { cookies } from 'next/headers'
import { dict as hi } from './hi'
import { dict as mr } from './mr'
import { dict as bn } from './bn'
import { dict as ta } from './ta'
import { dict as te } from './te'
import { dict as kn } from './kn'
import { dict as ml } from './ml'
import { dict as gu } from './gu'
import { dict as pa } from './pa'
import { dict as or } from './or'
import { dict as as } from './as'
import { dict as ur } from './ur'
import { LANG_COOKIE, isEnabledLang, type I18nLang } from '../i18n'

export interface InitialLang {
  lang: I18nLang
  /** Public/auth/legal subset shipped with the page (hi, or beta-over-hi). */
  dict?: Record<string, string>
}

// Namespaces that render on public + auth surfaces before the full
// pack lands. Panel namespaces stay in the lazy compact pack.
const SUBSET_PREFIXES = [
  'pub.', 'pub2.', 'pub6.', 'pub7.', 'auth.', 'auth2.', 'auth6.', 'reg.',
  'login.', 'patreg.', 'common.', 'pubv2.', 'uni.', 'med.', 'lang.',
  'otp.', 'app.', 'a11y.', 'v6.', 'panel.', 'ref.', 'footer.',
  'error.', 'legal.', 'privacy.', 'theme.',
]

const BETA_DICTS: Partial<Record<I18nLang, Record<string, string>>> = {
  mr, bn, ta, te, kn, ml, gu, pa, or, as, ur,
}

// Keys a beta pack may never override on the server either: legal /
// privacy text and the substitute disclaimer stay Hindi until a
// human reviewer approves a translation (isLegalFallbackKey).
const isLegalKey = (k: string) =>
  k.startsWith('legal.') ||
  k === 'med.substitutes.disclaimer' ||
  k === 'med.substitutes.insufficientData' ||
  k === 'med.substitutes.relatedNote'

function subsetOf(dict: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(dict).filter(([k]) => SUBSET_PREFIXES.some((p) => k.startsWith(p))),
  )
}

let hindiSubset: Record<string, string> | null = null
function getHindiSubset(): Record<string, string> {
  if (!hindiSubset) hindiSubset = subsetOf(hi)
  return hindiSubset
}

const betaSubsets = new Map<I18nLang, Record<string, string>>()
function getBetaSubset(lang: I18nLang): Record<string, string> {
  let merged = betaSubsets.get(lang)
  if (!merged) {
    const beta = Object.fromEntries(
      Object.entries(subsetOf(BETA_DICTS[lang] ?? {})).filter(([k]) => !isLegalKey(k)),
    )
    merged = { ...getHindiSubset(), ...beta }
    betaSubsets.set(lang, merged)
  }
  return merged
}

export async function initialLangFromCookie(): Promise<InitialLang> {
  const raw = (await cookies()).get(LANG_COOKIE)?.value?.trim().toLowerCase()
  if (raw && raw !== 'en' && isEnabledLang(raw)) {
    return raw === 'hi'
      ? { lang: 'hi', dict: getHindiSubset() }
      : { lang: raw, dict: getBetaSubset(raw) }
  }
  return { lang: 'en' }
}
