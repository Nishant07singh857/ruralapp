// Server-side translator for public sections (Lighthouse LCP).
//
// Public section bodies used to be client components solely because
// they called useT(), so the whole homepage/medicines tree hydrated
// before LCP on Slow 4G. They are now presentational views taking a
// `t` prop: the server renders them with this translator — English
// by default (mirrors the JSON-LD copy), Hindi when the swasth-lang
// cookie carries an explicit Hindi choice (fix round 4: no English
// flash) — and localized-section.tsx swaps in the client variant
// only when the user picks a different language in-session.
// English visitors download no section JS at all.
import { dict as en } from '@/lib/i18n/en'
import { dict as hi } from '@/lib/i18n/hi'
import { initialLangFromCookie } from '@/lib/i18n/server-lang'

export type TFunc = (key: string, vars?: Record<string, string | number>) => string

const makeT = (dict: Record<string, string>): TFunc => (key, vars) => {
  let s = dict[key] ?? en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}

export const serverT: TFunc = makeT(en)

/** Translator + language the server rendered, from the cookie. */
export async function serverLangT(): Promise<{ t: TFunc; lang: string }> {
  const { lang } = await initialLangFromCookie()
  return lang === 'hi' ? { t: makeT(hi), lang } : { t: serverT, lang: 'en' }
}
