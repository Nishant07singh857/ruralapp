'use client'

// Language-choice helpers only — NO selector UI lives here anymore
// (owner rule 2026-12-16: language selecting option hata do from
// public header/homepage, auth pages and all panel chrome; it stays
// only inside Profile/Settings screens, which render their own
// tiles). Default language is English (DEFAULT_LANG in lib/i18n).
// chooseLanguage is called from Profile and from explicit voice
// commands ("Hindi bolo") — never from chrome.
import { useAppStore, type Lang } from '@/store/app-store'
import { LANG_CHOSEN_KEY, languageInfo, type LanguageInfo } from '@/lib/i18n'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { translate } from '@/lib/i18n'

/** Speak a language's own name in that language (gesture-initiated). */
export function speakLanguageName(info: LanguageInfo) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(info.nativeName)
    if (info.voiceLocale) utterance.lang = info.voiceLocale
    utterance.rate = 0.85
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => info.voiceLocale && v.lang.toLowerCase().startsWith(info.code))
    if (voice) utterance.voice = voice
    window.speechSynthesis.speak(utterance)
  } catch {
    // No TTS on this device: the choice still applies.
  }
}

export function chooseLanguage(code: Lang, setLang: (l: Lang) => void, announce = true) {
  try {
    localStorage.setItem(LANG_CHOSEN_KEY, code)
  } catch {
    // storage unavailable: store persist still remembers the choice
  }
  setLang(code)
  // Persist server-side when logged in (final-audit F1) so the choice
  // follows the user to a new device instead of going stale. Local UI
  // already switched; a failed PATCH must not block the choice.
  try {
    if (useAppStore.getState().session) {
      void api.patch('/profile', { preferredLanguage: code }).catch(() => {
        toast.error(translate(code, 'common.error'))
      })
    }
  } catch {
    // store unavailable (SSR/tests): local choice still stands
  }
  const info = languageInfo(code)
  if (announce && info) speakLanguageName(info)
}
