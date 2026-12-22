// Server-side English translator for public sections (Lighthouse LCP).
//
// Public section bodies used to be client components solely because
// they called useT(), so the whole homepage/medicines tree hydrated
// before LCP on Slow 4G. They are now presentational views taking a
// `t` prop: the server renders them with this English translator
// (default language, mirrors the JSON-LD copy), and
// localized-section.tsx swaps in the client variant — same view,
// useT() — only when the user's chosen language is not English.
// English visitors download no section JS at all.
import { dict as en } from '@/lib/i18n/en'

export type TFunc = (key: string, vars?: Record<string, string | number>) => string

export const serverT: TFunc = (key, vars) => {
  let s = en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v))
    }
  }
  return s
}
