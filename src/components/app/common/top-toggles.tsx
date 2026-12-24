'use client'
// Voice-operation ON/OFF preference hook. (The old TopToggles chrome
// component was dead — no surface rendered it — and was deleted in
// re-audit 2B; language selection lives in LanguageMenu, default
// English always.)
import * as React from 'react'

export const VOICE_OPERATION_KEY = 'swasth-voice-operation'
export const VOICE_OPERATION_EVENT = 'swasth-voice-operation-change'

export function setVoiceOperation(on: boolean) {
  try { localStorage.setItem(VOICE_OPERATION_KEY, on ? 'on' : 'off') } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(VOICE_OPERATION_EVENT, { detail: on }))
}

export function useVoiceOperation(): [boolean, (on: boolean) => void] {
  const [on, setOn] = React.useState(true)
  React.useEffect(() => {
    try { setOn(localStorage.getItem(VOICE_OPERATION_KEY) !== 'off') } catch { /* default ON */ }
    const handler = (e: Event) => setOn(Boolean((e as CustomEvent).detail))
    window.addEventListener(VOICE_OPERATION_EVENT, handler)
    return () => window.removeEventListener(VOICE_OPERATION_EVENT, handler)
  }, [])
  return [on, setVoiceOperation]
}

