// Server-side translator for public sections (Lighthouse LCP).
//
// Public section bodies used to be client components solely because
// they called useT(), so the whole homepage/medicines tree hydrated
// before LCP on Slow 4G. They are now presentational views taking a
// `t` prop: the server renders them with this translator — English
// by default (mirrors the JSON-LD copy), Hindi when the swasth-lang
// cookie carries an explicit Hindi choice (fix round 4: no English
// flash), beta subset over Hindi fallback for a beta choice
// (re-audit 7: SSR already matches the settled client UI, never
// English under a beta lang attribute) — and localized-section.tsx
// swaps in the client variant only when the user picks a different
// language in-session. English visitors download no section JS.
import { dict as en } from '@/lib/i18n/en'
import { dict as hi } from '@/lib/i18n/hi'
import { initialLangFromCookie } from '@/lib/i18n/server-lang'

export type TFunc = (key: string, vars?: Record<string, string | number>) => string

const makeT = (dict: Record<string, string>): TFunc => (key, vars) => {
  // Same fallback chain as translate(): chosen -> Hindi -> English.
  // For Hindi dict === hi; for beta dict is the beta-over-Hindi
  // subset, and hi covers any public key outside the subset.
  let s = dict[key] ?? (dict === en ? undefined : hi[key]) ?? en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}

export const serverT: TFunc = makeT(en)

/** Translator + language the server rendered, from the cookie.
 *  `lang` is the CHOICE (beta included) so LocalizedSection does not
 *  swap in the client variant for a language already server-rendered;
 *  <html lang> separately declares the rendered majority language. */
export async function serverLangT(): Promise<{ t: TFunc; lang: string }> {
  const { lang, dict } = await initialLangFromCookie()
  if (lang === 'hi') return { t: makeT(hi), lang }
  if (lang !== 'en' && dict) return { t: makeT(dict), lang }
  return { t: serverT, lang: 'en' }
}
