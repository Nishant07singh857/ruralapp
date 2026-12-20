'use client'

import * as React from 'react'
import { Delete } from 'lucide-react'

// Big number pad for zero-learning login (papa: "jo insan ko app nhi
// chalne aata hai unke liye hai"): huge touch targets, spoken digit
// feedback in the chosen language, no keyboard needed. Works for the
// 10-digit mobile number, the 6-digit OTP and the PIN.
export function NumberPad({
  value,
  onChange,
  maxLength,
  lang,
  speakDigits = true,
}: {
  value: string
  onChange: (next: string) => void
  maxLength: number
  lang: string
  speakDigits?: boolean
}) {
  const speak = React.useCallback(
    (text: string) => {
      if (!speakDigits || typeof window === 'undefined' || !('speechSynthesis' in window)) return
      try {
        void import('@/lib/voice/speech').then((m) => m.speak(text, lang))
      } catch { /* voice is guidance, never a blocker */ }
    },
    [lang, speakDigits],
  )

  const press = (digit: string) => {
    if (value.length >= maxLength) return
    speak(digit)
    onChange(value + digit)
  }
  const backspace = () => {
    speak(lang === 'en' ? 'Deleted' : 'मिटाया')
    onChange(value.slice(0, -1))
  }

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'back']
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={lang === 'en' ? 'Number pad' : 'नंबर पैड'}>
      {keys.map((key, i) =>
        key === '' ? (
          <span key={i} aria-hidden />
        ) : key === 'back' ? (
          <button
            key={i}
            type="button"
            onClick={backspace}
            aria-label={lang === 'en' ? 'Delete last number' : 'आखिरी अंक मिटाएं'}
            className="pressable flex h-16 items-center justify-center rounded-full border border-sw-hairline bg-sw-mint/70 text-xl font-semibold text-sw-forest shadow-[0_12px_24px_-18px_rgba(11,61,42,0.6)] outline-none transition duration-150 ease-out hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 active:bg-sw-forest active:text-white"
          >
            <Delete className="h-7 w-7" />
          </button>
        ) : (
          <button
            key={i}
            type="button"
            onClick={() => press(key)}
            aria-label={key}
            className="pressable h-16 rounded-full border border-sw-hairline bg-white text-2xl font-extrabold tabular-nums text-sw-ink shadow-[0_12px_24px_-18px_rgba(11,61,42,0.6)] outline-none transition duration-150 ease-out hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 active:bg-sw-forest active:text-white"
          >
            {key}
          </button>
        ),
      )}
    </div>
  )
}

/** Speak a guidance/error line in the chosen language (best-effort). */
export function speakLine(text: string, lang: string) {
  if (typeof window === 'undefined' || !text) return
  try {
    void import('@/lib/voice/speech').then((m) => m.speak(text, lang))
  } catch { /* ignore */ }
}
