'use client'

/** Speak a guidance/error line in the chosen language (best-effort).
 *  Moved out of the deleted quick-unlock pad (removed 2026-12-21);
 *  the universal role switcher and Google login still speak errors. */
export function speakLine(text: string, lang: string) {
  if (typeof window === 'undefined' || !text) return
  try {
    void import('@/lib/voice/speech').then((m) => m.speak(text, lang))
  } catch { /* voice is guidance, never a blocker */ }
}
