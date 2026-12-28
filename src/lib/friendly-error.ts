// friendlyError — the ONLY way an error reaches the user.
//
// Raw `e.message` must never be shown: it leaks server internals
// ("Request failed (500)", Prisma/stack text, English-only strings) and
// tells a rural user nothing actionable. This mapper classifies any
// thrown value by status / code / message pattern into a known
// category and returns a clean, localised message (+ retry hint when
// retrying can help). The raw message is used ONLY for classification,
// never returned.
//
// Language without React: callers in catch blocks often have no `t` in
// scope, so the active language is read from the same place the store
// persists it — localStorage `swasth-store` ({state:{lang}}), honouring
// the store's rule that an un-chosen language means English
// (`swasth-lang-chosen` flag, see src/store/app-store.ts). No store
// import: that would drag routes/query-client into every catch block
// and risk import cycles. Callers that DO have `t`/lang may pass them.
//
// i18n keys: error.friendly.* (en+hi parity; coordinator adds them to
// the dictionaries). Until a key exists in the loaded dictionary,
// translate() returns the key itself and we fall back to the built-in
// en/hi strings below — the user never sees a raw key either.

import { translate, type I18nLang } from './i18n'

export type FriendlyErrorCategory =
  | 'otp-wrong'
  | 'otp-expired'
  | 'otp-too-many'
  | 'network'
  | 'auth'
  | 'credentials'
  | 'permission'
  | 'not-found'
  | 'validation'
  | 'conflict'
  | 'rate-limit'
  | 'google-otp-first'
  | 'plan-upgrade'
  | 'unavailable'
  | 'server'
  | 'generic'

export interface FriendlyErrorInfo {
  category: FriendlyErrorCategory
  /** i18n key for the message, e.g. 'error.friendly.network'. */
  key: string
  /** True when simply trying again can plausibly succeed. */
  retryable: boolean
  /** i18n key for the retry hint, present only when retryable. */
  retryHintKey?: string
}

export interface FriendlyErrorOptions {
  /** Explicit language; wins over the persisted store language. */
  lang?: I18nLang
  /** Explicit translator (e.g. useT's `t`); wins over lang/store. */
  t?: (key: string) => string
  /**
   * Context-specific fallback ("Could not save the coupon"), already
   * localised by the caller. Used ONLY when the error classifies as
   * 'generic' — a known category (network, session, …) is more useful
   * than the caller's guess. A bare i18n key is also accepted and
   * translated; if it does not resolve, the generic message is used.
   */
  fallback?: string
}

const RETRYABLE: ReadonlySet<FriendlyErrorCategory> = new Set(['network', 'rate-limit', 'server'])

// Built-in strings, used until error.friendly.* lands in the en/hi
// dictionaries (and for beta languages whose pack has not loaded).
// Keep in sync with the dictionary values when they are added.
const BUILTIN: Record<'en' | 'hi', Record<FriendlyErrorCategory | 'retryHint', string>> = {
  en: {
    'otp-wrong': 'This code is wrong. Please check and try again.',
    'otp-expired': 'This code has expired. Please ask for a new code.',
    'otp-too-many': 'Too many wrong attempts. Please ask for a new code.',
    network: 'No connection. Please check your internet.',
    auth: 'Your session has ended. Please log in again.',
    credentials: 'Email or password is incorrect. Please check and try again.',
    permission: 'You do not have permission to do this.',
    'not-found': 'This could not be found. It may have been removed.',
    validation: 'Some details look incorrect. Please check and try again.',
    conflict: 'This was already done or changed by someone else. Please refresh and check.',
    'rate-limit': 'Too many attempts. Please wait a little.',
    'google-otp-first': 'First log in once with the code sent to your email. After that, Google login will work.',
    'plan-upgrade': 'This feature needs a higher plan. Please upgrade to continue.',
    unavailable: 'This is not available yet. Please use another way for now.',
    server: 'Something went wrong on our side.',
    generic: 'Something went wrong.',
    retryHint: 'Please try again in a moment.',
  },
  hi: {
    'otp-wrong': 'यह code गलत है। कृपया जाँचकर फिर कोशिश करें।',
    'otp-expired': 'यह code खत्म हो गया है। कृपया नया code माँगें।',
    'otp-too-many': 'बहुत बार गलत code डाला गया। कृपया नया code माँगें।',
    network: 'इंटरनेट नहीं चल रहा है। कृपया अपना कनेक्शन देखें।',
    auth: 'आपका सत्र खत्म हो गया है। कृपया फिर से लॉगिन करें।',
    credentials: 'ईमेल या पासवर्ड गलत है। कृपया जाँचकर फिर कोशिश करें।',
    permission: 'आपको यह करने की अनुमति नहीं है।',
    'not-found': 'यह नहीं मिला। हो सकता है यह हटा दिया गया हो।',
    validation: 'कुछ जानकारी गलत लग रही है। कृपया जाँचकर फिर कोशिश करें।',
    conflict: 'यह पहले ही हो चुका है या किसी और ने बदल दिया है। कृपया पेज ताज़ा करके देखें।',
    'rate-limit': 'बहुत ज़्यादा कोशिशें हो गईं। कृपया थोड़ा रुकें।',
    'google-otp-first': 'पहले एक बार अपने ईमेल पर आए कोड से लॉगिन करें। उसके बाद Google लॉगिन काम करेगा।',
    'plan-upgrade': 'यह सुविधा ऊँचे plan में मिलती है। जारी रखने के लिए upgrade करें।',
    unavailable: 'यह सुविधा अभी उपलब्ध नहीं है। कृपया अभी दूसरा तरीका इस्तेमाल करें।',
    server: 'हमारी तरफ़ कुछ गड़बड़ हो गई।',
    generic: 'कुछ गड़बड़ हो गई।',
    retryHint: 'कृपया थोड़ी देर में फिर कोशिश करें।',
  },
}

function asRecord(err: unknown): Record<string, unknown> {
  return err && typeof err === 'object' ? (err as Record<string, unknown>) : {}
}

function statusOf(err: unknown): number | undefined {
  const r = asRecord(err)
  for (const v of [r.status, r.statusCode, asRecord(r.response).status]) {
    if (typeof v === 'number' && v > 0) return v
  }
  // api-client throws `Request failed (503)` when the body has no message.
  const m = messageOf(err).match(/request failed \((\d{3})\)/i)
  return m ? Number(m[1]) : undefined
}

function codeOf(err: unknown): string {
  const r = asRecord(err)
  const code = r.code ?? asRecord(r.error).code
  return typeof code === 'string' ? code.toUpperCase() : ''
}

function messageOf(err: unknown): string {
  if (typeof err === 'string') return err
  const r = asRecord(err)
  if (typeof r.message === 'string') return r.message
  const nested = asRecord(r.error).message
  return typeof nested === 'string' ? nested : ''
}

/** Classify any thrown value. Pure; safe on null/strings/objects. */
export function classifyError(err: unknown): FriendlyErrorCategory {
  const status = statusOf(err)
  const code = codeOf(err)
  const name = typeof asRecord(err).name === 'string' ? (asRecord(err).name as string) : ''
  const msg = messageOf(err).toLowerCase()

  // Network first: a fetch TypeError has no status/code to trust.
  if (
    code === 'NETWORK_ERROR' ||
    name === 'AbortError' ||
    /failed to fetch|network ?error|network request failed|load failed|offline|timed? ?out|econn|socket|dns|internet connection/.test(msg)
  ) {
    return 'network'
  }
  // Google before first email-code login is an instruction, not a
  // permission failure (403) — say exactly what to do first.
  if (code === 'GOOGLE_OTP_FIRST') return 'google-otp-first'
  // 402 plan gate: honest upgrade message, never a generic failure.
  if (status === 402 || code === 'PLAN_UPGRADE_REQUIRED') return 'plan-upgrade'
  // Not-configured services (Google/ABHA/…) are "not available yet",
  // distinct from a server error the user should retry blindly.
  if (/NOT_CONFIGURED|NOT_IMPLEMENTED/.test(code)) return 'unavailable'
  if (code === 'OTP_TOO_MANY_ATTEMPTS' || code === 'OTP_LOCKED') return 'otp-too-many'
  if (code === 'OTP_EXPIRED') return 'otp-expired'
  if (code === 'OTP_INVALID' || code === 'INVALID_OTP' || /otp (is )?(wrong|invalid|incorrect)/.test(msg)) return 'otp-wrong'
  if (status === 429 || /rate.?limit|too many (requests|attempts)/.test(code + ' ' + msg)) return 'rate-limit'
  // Wrong email/password at login is NOT a session expiry (senior
  // tester 2026-12-28): say the credentials are wrong.
  if (code === 'INVALID_CREDENTIALS' || /invalid credentials|email or password (is )?incorrect|wrong password/.test(msg)) {
    return 'credentials'
  }
  if (
    status === 401 ||
    ['UNAUTHORIZED', 'SESSION_EXPIRED', 'TOKEN_EXPIRED', 'MUST_CHANGE_PASSWORD', 'GOOGLE_TOKEN_INVALID'].includes(code) ||
    /unauthori[sz]ed|session (has )?expired|token (has )?expired|login required|please log ?in|current password (is )?wrong/.test(msg) ||
    code === 'CURRENT_PASSWORD_WRONG'
  ) {
    return 'auth'
  }
  if (
    status === 403 ||
    ['FORBIDDEN', 'AI_CONSENT_REQUIRED', 'CONSENT_REQUIRED', 'ASSISTED_NOT_ALLOWED'].includes(code) ||
    /forbidden|permission|not allowed|access denied|consent required/.test(msg)
  ) {
    return 'permission'
  }
  if (status === 404 || code.endsWith('_NOT_FOUND') || code === 'NOT_FOUND' || /not found/.test(msg)) {
    return 'not-found'
  }
  if (
    status === 409 ||
    /CONFLICT|ALREADY_|_EXISTS|DECISION_CONFLICT/.test(code) ||
    /already (exists|registered|decided|done)/.test(msg)
  ) {
    return 'conflict'
  }
  if (
    status === 400 ||
    status === 422 ||
    /^(INVALID|BAD_|VALIDATION)/.test(code) ||
    code === 'DOCUMENTS_INCOMPLETE' ||
    /invalid|validation|is required|must be|too (short|long|small|large)|please (enter|check|provide)/.test(msg)
  ) {
    return 'validation'
  }
  if ((status !== undefined && status >= 500) || /INTERNAL|GATEWAY/.test(code) || /internal server|service unavailable|bad gateway|server error/.test(msg)) {
    return 'server'
  }
  return 'generic'
}

/** Category + message key + retry hint, for callers rendering their own UI. */
export function friendlyErrorInfo(err: unknown): FriendlyErrorInfo {
  const category = classifyError(err)
  const retryable = RETRYABLE.has(category)
  return {
    category,
    key: `error.friendly.${category}`,
    retryable,
    ...(retryable ? { retryHintKey: 'error.friendly.retryHint' } : {}),
  }
}

const KNOWN_LANGS: ReadonlySet<string> = new Set([
  'hi', 'en', 'mr', 'bn', 'ta', 'te', 'kn', 'ml', 'gu', 'pa', 'or', 'as', 'ur',
])

/** Persisted store language; un-chosen is the English default
 *  (owner rule 2026-12-24: browser language never auto-switches). */
function storedLang(): I18nLang {
  try {
    if (typeof localStorage === 'undefined') return 'en'
    if (!localStorage.getItem('swasth-lang-chosen')) return 'en'
    const raw = localStorage.getItem('swasth-store')
    const lang = raw ? (JSON.parse(raw) as { state?: { lang?: unknown } })?.state?.lang : undefined
    return typeof lang === 'string' && KNOWN_LANGS.has(lang) ? (lang as I18nLang) : 'en'
  } catch {
    return 'en'
  }
}

const KEY_LIKE = /^[a-z][a-z0-9]*(\.[a-zA-Z0-9]+)+$/

/**
 * Clean user-facing message for any thrown value. Never returns the
 * raw error message or an unresolved i18n key.
 *
 *   toast.error(friendlyError(e))
 *   toast.error(friendlyError(e, t('coupons.saveFailed')))
 *   setError(friendlyError(e, { t }))
 */
export function friendlyError(
  err: unknown,
  fallbackOrOptions?: string | FriendlyErrorOptions,
): string {
  const opts: FriendlyErrorOptions =
    typeof fallbackOrOptions === 'string' ? { fallback: fallbackOrOptions } : (fallbackOrOptions ?? {})
  const lang = opts.lang ?? storedLang()
  const builtinLang = lang === 'hi' ? 'hi' : 'en'

  const resolve = (key: string, builtin: string, enBuiltin?: string): string => {
    const viaT = opts.t ? opts.t(key) : translate(lang, key)
    if (!viaT || viaT === key) return builtin
    // Hindi pack lazy-loads; before it arrives translate() falls back to
    // English. Prefer the built-in Hindi string over English fallback.
    if (builtinLang === 'hi' && enBuiltin && viaT === enBuiltin) return builtin
    return viaT
  }

  const info = friendlyErrorInfo(err)

  if (info.category === 'generic' && opts.fallback) {
    const fb = opts.fallback.trim()
    if (fb && !KEY_LIKE.test(fb)) return fb
    if (fb) {
      const viaT = opts.t ? opts.t(fb) : translate(lang, fb)
      if (viaT && viaT !== fb) return viaT
    }
  }

  const message = resolve(info.key, BUILTIN[builtinLang][info.category], BUILTIN.en[info.category])
  if (!info.retryable) return message
  const hint = resolve('error.friendly.retryHint', BUILTIN[builtinLang].retryHint, BUILTIN.en.retryHint)
  return `${message} ${hint}`
}
