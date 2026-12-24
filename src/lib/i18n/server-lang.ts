// Server-side chosen-language resolution (fix round 4).
//
// The explicit language choice is mirrored to the swasth-lang cookie
// (writeLangCookie in ../i18n.ts) so public/auth pages can render in
// Hindi on the FIRST paint instead of flashing English while the
// client store rehydrates and the Hindi chunk downloads. No cookie =
// English default (owner rule 2026-12-24) — the browser language is
// never consulted. Only Hindi (the full-parity pack) is server-
// rendered today; beta languages keep the client swap with their
// Hindi fallback, exactly as before.
import { cookies } from 'next/headers'
import { dict as hi } from './hi'
import { LANG_COOKIE, isEnabledLang, type I18nLang } from '../i18n'

export interface InitialLang {
  lang: I18nLang
  /** Public/auth/legal subset shipped with the page (Hindi only). */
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

let hindiSubset: Record<string, string> | null = null
function getHindiSubset(): Record<string, string> {
  if (!hindiSubset) {
    hindiSubset = Object.fromEntries(
      Object.entries(hi).filter(([k]) => SUBSET_PREFIXES.some((p) => k.startsWith(p))),
    )
  }
  return hindiSubset
}

export async function initialLangFromCookie(): Promise<InitialLang> {
  const raw = (await cookies()).get(LANG_COOKIE)?.value?.trim().toLowerCase()
  if (raw && raw !== 'en' && isEnabledLang(raw)) {
    return raw === 'hi' ? { lang: 'hi', dict: getHindiSubset() } : { lang: raw }
  }
  return { lang: 'en' }
}
