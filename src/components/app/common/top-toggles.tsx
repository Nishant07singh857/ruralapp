'use client'
// Top toggles (papa): language select (all 13, English default) +
// Voice Operation ON/OFF — both at the top, everywhere.
import * as React from 'react'
import { Globe, Mic } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { ENABLED_LANGUAGES, LANG_CHOSEN_KEY } from '@/lib/i18n'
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
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const [voiceOn, setVoiceOn] = useVoiceOperation()
  return (
    <div className={`flex min-w-0 flex-nowrap items-center gap-1.5 text-foreground sm:gap-2 ${className}`}>
      <label className="flex min-h-12 min-w-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-2.5 text-sm font-medium text-sw-ink sm:px-3">
        <Globe className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
        <span className="sr-only">{t('toggle.language')}</span>
        <select
          aria-label={t('toggle.language')}
          value={lang}
          onChange={(e) => {
            const code = e.target.value as Lang
            setLang(code)
            try { localStorage.setItem(LANG_CHOSEN_KEY, code) } catch { /* ignore */ }
          }}
          className="min-h-12 w-auto min-w-0 max-w-[4.75rem] truncate bg-transparent text-base font-medium text-sw-ink outline-none min-[420px]:max-w-[7rem] sm:max-w-[11rem] [&>option]:bg-sw-card [&>option]:text-sw-ink"
        >
          {ENABLED_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.nativeName}</option>
          ))}
        </select>
      </label>
      {!hideVoice && (
      <button
        type="button"
        role="switch"
        aria-checked={voiceOn}
        aria-label={t('toggle.voice')}
        title={t('toggle.voice')}
        onClick={() => setVoiceOn(!voiceOn)}
        className="pressable flex min-h-12 shrink-0 items-center gap-1.5 rounded-full border border-sw-hairline bg-sw-card px-2.5 text-sm font-medium text-sw-ink sm:px-3"
      >
        <Mic className="h-5 w-5 shrink-0 text-sw-forest" aria-hidden />
        {!compact && <span className="hidden sm:inline">{t('toggle.voiceShort')}</span>}
        <span className={`relative h-6 w-9 shrink-0 rounded-full transition-colors sm:w-11 ${voiceOn ? 'bg-sw-forest' : 'bg-sw-muted/50'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${voiceOn ? 'left-[14px] sm:left-[22px]' : 'left-0.5'}`} />
        </span>
        <span className="hidden font-bold min-[420px]:inline">{voiceOn ? t('toggle.on') : t('toggle.off')}</span>
      </button>
      )}
    </div>
  )
}
