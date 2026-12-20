'use client'
// Voice Operation ON/OFF toggle for chrome (public/auth/panel headers).
// Language selection deliberately does NOT live in chrome (owner rule
// 2026-12-16): it lives only in Profile/Settings. Default English.
import * as React from 'react'
import { Mic } from 'lucide-react'
import { useT } from './use-t'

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

export function TopToggles({ compact = false, hideVoice = false, className = '' }: { compact?: boolean; hideVoice?: boolean; className?: string }) {
  const t = useT()
  const [voiceOn, setVoiceOn] = useVoiceOperation()
  if (hideVoice) return null
  return (
    <div className={`flex min-w-0 flex-nowrap items-center gap-1.5 text-foreground sm:gap-2 ${className}`}>
      <button
        type="button"
        role="switch"
        aria-checked={voiceOn}
        aria-label={t('toggle.voice')}
        title={t('toggle.voice')}
        onClick={() => setVoiceOn(!voiceOn)}
        className="pressable flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-2.5 text-sm font-medium text-sw-ink outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive sm:px-3"
      >
        <Mic className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
        {!compact && <span className="hidden sm:inline">{t('toggle.voiceShort')}</span>}
        <span className={`relative h-6 w-9 shrink-0 rounded-full transition-colors sm:w-11 ${voiceOn ? 'bg-sw-forest' : 'bg-sw-muted/50'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] duration-200 ease-out ${voiceOn ? 'left-[14px] sm:left-[22px]' : 'left-0.5'}`} />
        </span>
        <span className="hidden font-bold min-[420px]:inline">{voiceOn ? t('toggle.on') : t('toggle.off')}</span>
      </button>
    </div>
  )
}
