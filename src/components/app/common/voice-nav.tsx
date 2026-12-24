'use client'

// Voice navigation mic SHELL — static button only (audit P2 perf).
// The engine (panel + lib/voice-nav parser + lib/voice/intent +
// lib/voice/commands + speech, ~100 KB raw) lives in
// ./voice-nav-panel.tsx and is dynamic-imported on the first mic
// tap, so public first load no longer pays for voice that most
// visitors never open. The tap that loads the chunk also starts
// listening (autoStart), so the user never taps twice. If the
// chunk cannot load (offline first visit), the shell says so and
// offers retry — every page the mic opens stays reachable by tap.
//
// Patient section only: public header (guest) and patient panel
// topbar (/app, PATIENT/FAMILY_MEMBER gated by the caller).

import * as React from 'react'
import { Mic } from 'lucide-react'
import type { VoiceNavSurface } from '@/lib/voice-nav'
import { useEffectiveLang } from '@/components/app/common/use-t'
import type { VoiceNavPanel as VoiceNavPanelComponent } from './voice-nav-panel'

const isHi = (lang: string) => lang === 'hi' || lang === 'mr'
const line = (lang: string, en: string, hi: string) => (isHi(lang) ? hi : en)

export function VoiceNavButton({
  surface,
  align = 'end',
  showLabel = false,
  className = '',
}: {
  surface: VoiceNavSurface
  /** Panel anchoring: 'end' when the mic sits at the header's end. */
  align?: 'start' | 'end'
  /** Word label beside the mic (patient topbar ≥600px). */
  showLabel?: boolean
  className?: string
}) {
  const lang = useEffectiveLang() as string
  const [Panel, setPanel] = React.useState<typeof VoiceNavPanelComponent | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [failed, setFailed] = React.useState(false)

  const load = React.useCallback(() => {
    if (loading) return
    setLoading(true)
    setFailed(false)
    import('./voice-nav-panel')
      .then((m) => setPanel(() => m.VoiceNavPanel))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false))
  }, [loading])

  if (Panel) {
    return (
      <Panel surface={surface} align={align} showLabel={showLabel} className={className} autoStart />
    )
  }

  return (
    <div data-voice-nav={surface} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        aria-label={line(lang, 'Voice — say a page name, it opens', 'आवाज़ — पेज का नाम बोलिए, खुल जाएगा')}
        aria-expanded={failed}
        aria-busy={loading}
        onClick={load}
        style={{ background: 'linear-gradient(135deg,#0b3b36,#0e574c)' }}
        className={`pressable relative flex h-12 min-w-12 items-center justify-center gap-1.5 rounded-full text-white shadow-[0_14px_28px_-16px_rgba(11,59,54,0.8)] outline-none ring-1 ring-[#c6922a]/60 transition hover:bg-sw-forest-deep focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 ${
          showLabel ? 'min-[600px]:px-4' : ''
        } ${loading ? 'opacity-70' : ''}`}
      >
        <span className="relative flex items-center gap-1.5">
          <Mic className={`h-5 w-5 ${loading ? 'motion-safe:animate-pulse' : ''}`} aria-hidden />
          {showLabel && (
            <span className="hidden text-base font-semibold min-[600px]:inline">
              {line(lang, 'Voice', 'आवाज़')}
            </span>
          )}
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[#e3b959]" />
        </span>
      </button>
      {failed && (
        <div
          role="alert"
          style={{ width: 'min(calc(100vw - 2rem),22rem)' }}
          className={`absolute top-[calc(100%+0.5rem)] z-50 rounded-sheet border border-sw-hairline bg-sw-card p-4 text-sw-ink shadow-float ${
            align === 'start' ? 'start-0' : 'end-0'
          }`}
        >
          <p className="text-base leading-relaxed">
            {line(
              lang,
              'Voice could not load (network?). You can still tap every page link, or try the mic again.',
              'आवाज़ लोड नहीं हुई (नेटवर्क?)। आप हर पेज के लिंक को दबा सकते हैं, या माइक फिर आज़माएँ।',
            )}
          </p>
          <button
            type="button"
            onClick={load}
            className="pressable mt-3 inline-flex min-h-12 items-center rounded-full bg-sw-forest px-4 font-semibold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
          >
            {line(lang, 'Try again', 'फिर आज़माएँ')}
          </button>
        </div>
      )}
    </div>
  )
}
