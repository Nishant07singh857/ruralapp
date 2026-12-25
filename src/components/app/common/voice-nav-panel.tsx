'use client'

// Voice navigation ENGINE (panel + parser + speech) — lazy chunk,
// loaded by the static mic shell in ./voice-nav.tsx only on mic
// interaction, so public first load pays nothing for voice until a
// user actually taps the mic (audit P2 perf). Do not import this
// file statically from chrome/topbar; the shell dynamic-imports it.
//
// Patient section only: public header (guest) and patient panel
// topbar (/app, PATIENT/FAMILY_MEMBER gated by the caller).
// Jo bolo, turant vo khole: "dawai", "doctor kholo", "mera order",
// "paracetamol dhundo" open that page/search immediately, no confirm.
// Order/payment asks only open the page — the final tap is the user's.
//
// Reuses the existing speech engine (lib/voice/speech: recognition
// locale per selected language), emergency + error lines
// (lib/voice/commands) and the pure parser in lib/voice-nav.
// Replies are Hindi (hi/mr) or English (everyone else) — the panel
// discloses that for mr/bn/ta instead of pretending full voice in
// those languages. Transcripts are never logged or sent anywhere by
// this component; recognition is the browser's own service (stated
// in the panel). Typed fallback is always visible, so denied
// permission / unsupported browsers are never a dead end.

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Mic, Phone, X } from 'lucide-react'
import { useAppStore } from '@/store/app-store'
import { parseVoiceNav, VOICE_NAV_EXAMPLES, type VoiceNavSurface } from '@/lib/voice-nav'
import { parseVoiceIntent } from '@/lib/voice/intent'
import { emergencyLine, listenErrorLine } from '@/lib/voice/commands'
import {
  listenOnce, speak, stopSpeaking, recognitionSupported, type ListenHandle,
} from '@/lib/voice/speech'
import { PENDING_VOICE_KEY, VOICE_AUTOSTART_KEY } from '@/lib/voice/pending'

const isHi = (lang: string) => lang === 'hi' || lang === 'mr'
const line = (lang: string, en: string, hi: string) => (isHi(lang) ? hi : en)

export function VoiceNavPanel({
  surface,
  align = 'end',
  showLabel = false,
  className = '',
  autoStart = false,
}: {
  surface: VoiceNavSurface
  /** Panel anchoring: 'end' when the mic sits at the header's end. */
  align?: 'start' | 'end'
  /** Word label beside the mic (patient topbar ≥600px). */
  showLabel?: boolean
  className?: string
  /** Shell passes true: the tap that loaded this chunk was the mic
   *  tap, so start listening on mount instead of asking for a
   *  second tap. */
  autoStart?: boolean
}) {
  const router = useRouter()
  const lang = useAppStore((s) => s.lang) as string
  const [open, setOpen] = React.useState(false)
  const [listening, setListening] = React.useState(false)
  const [heard, setHeard] = React.useState('')
  const [message, setMessage] = React.useState('')
  const [result, setResult] = React.useState('')
  const [emergency, setEmergency] = React.useState(false)
  const [typed, setTyped] = React.useState('')
  const listenRef = React.useRef<ListenHandle | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const [panelShift, setPanelShift] = React.useState(0)
  const handleRef = React.useRef<(text: string) => void>(() => {})

  const examples = VOICE_NAV_EXAMPLES[surface][isHi(lang) ? 'hi' : 'en']

  const close = React.useCallback(() => {
    listenRef.current?.stop()
    setListening(false)
    setOpen(false)
    stopSpeaking()
  }, [])

  // Close on outside tap / Escape; keyboard users keep full access to
  // every link the mic can open (voice is an addition, never a gate).
  React.useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])

  React.useEffect(() => () => {
    listenRef.current?.stop()
    stopSpeaking()
  }, [])

  // Viewport clamp: panel anchors to the mic (align start on phones,
  // end in patient topbar) but the mic is not always at the viewport
  // edge — shift back inside a 16px gutter (320/390px safe).
  React.useLayoutEffect(() => {
    if (!open) { setPanelShift(0); return }
    const el = panelRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const gutter = 16
    let shift = 0
    if (rect.right > window.innerWidth - gutter) shift = window.innerWidth - gutter - rect.right
    if (rect.left + shift < gutter) shift = gutter - rect.left
    if (shift !== 0) setPanelShift(shift)
  }, [open])

  function handleTranscript(raw: string) {
    const text = raw.trim()
    if (!text) return
    setHeard(text)
    const nav = parseVoiceNav(text, surface)

    if (nav.kind === 'emergency') {
      setEmergency(true)
      const msg = emergencyLine(lang)
      setMessage(msg)
      setResult(msg)
      setOpen(true)
      speak(msg, lang)
      return
    }
    setEmergency(false)

    if (nav.kind === 'back') {
      const msg = line(lang, 'Going back.', 'वापस जा रहा हूँ।')
      setResult(msg)
      setOpen(false)
      speak(msg, lang)
      window.history.back()
      return
    }

    if (nav.kind === 'navigate') {
      // Patient medicine ask -> voice-order flow: hand it the parsed
      // need exactly like the global operator does; that flow readback-
      // confirms before anything is posted.
      if (nav.target === 'voice-order' && nav.query) {
        try {
          sessionStorage.setItem(PENDING_VOICE_KEY, JSON.stringify(parseVoiceIntent(text)))
          sessionStorage.setItem(VOICE_AUTOSTART_KEY, '1')
        } catch { /* storage unavailable: page still opens */ }
      }
      const label = isHi(lang) ? nav.labelHi : nav.labelEn
      const msg = nav.sensitive
        ? line(
            lang,
            `${label} opened. For safety, voice will not place or pay for an order — please tap the final button yourself.`,
            `${label} खुल गया। सुरक्षा के लिए आवाज़ से ऑर्डर या भुगतान नहीं होगा — अंतिम बटन कृपया खुद दबाएँ।`,
          )
        : nav.needsLogin
          ? line(lang, `Please log in first — then ${label} will open.`, `पहले लॉगिन करें — फिर ${label} खुलेगा।`)
          : line(lang, `${label} opened.`, `${label} खुल गया।`)
      setResult(msg)
      setMessage(msg)
      setOpen(false)
      speak(msg, lang)
      router.push(nav.href)
      return
    }

    const msg = line(
      lang,
      `Sorry, I did not understand "${text}". Try: ${examples.join(', ')}.`,
      `माफ़ करें, "${text}" समझ नहीं आया। बोलिए: ${examples.join(', ')}।`,
    )
    setMessage(msg)
    setResult(msg)
    setOpen(true)
    speak(msg, lang)
  }
  React.useEffect(() => {
    handleRef.current = handleTranscript
  })

  function startListening() {
    setEmergency(false)
    setHeard('')
    setOpen(true)
    if (!recognitionSupported()) {
      const msg = listenErrorLine('unsupported', lang)
      setMessage(msg)
      setResult(msg)
      speak(msg, lang)
      return
    }
    stopSpeaking()
    setListening(true)
    setMessage(line(lang, 'Listening… speak now', 'सुन रहा हूँ… बोलिए'))
    listenRef.current = listenOnce({
      lang,
      onInterim: (text) => setHeard(text),
      onFinal: (text) => {
        setListening(false)
        handleRef.current(text)
      },
      onError: (error) => {
        setListening(false)
        const msg = listenErrorLine(error, lang)
        setMessage(msg)
        setResult(msg)
        setOpen(true)
        speak(msg, lang)
      },
      onEnd: () => setListening(false),
    })
  }

  // Reply-language disclosure (honesty): recognition follows the
  // selected language, but replies are Hindi for mr and English for
  // bn/ta (and every other beta language) — say so in the user's
  // own language where we have the copy, before they speak.
  const replyNote =
    lang === 'mr'
      ? 'टीप: आवाज़ाची उत्तरे हिंदीत येतील. हिंदी किंवा इंग्रजी शब्द बोलून पहा.'
      : lang === 'bn'
        ? 'নোট: ভয়েসের উত্তর ইংরেজিতে আসবে। হিন্দি বা ইংরেজি শব্দ বলে দেখুন।'
        : lang === 'ta'
          ? 'குறிப்பு: குரல் பதில்கள் ஆங்கிலத்தில் வரும். இந்தி அல்லது ஆங்கிலச் சொற்களைச் சொல்லிப் பாருங்கள்.'
          : lang !== 'hi' && lang !== 'en'
            ? 'Note: voice replies come in English. Try Hindi or English words.'
            : ''

  const autoStartedRef = React.useRef(false)
  React.useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true
      startListening()
    }
    // startListening is re-created per render; the ref guards re-runs.
  }, [autoStart])


  return (
    <div ref={rootRef} data-voice-nav={surface} className={`relative shrink-0 ${className}`}>
      {/* Screen-reader result survives the panel closing on navigation. */}
      <span className="sr-only" role="status" aria-live="polite">{result}</span>
      <button
        type="button"
        aria-label={
          listening
            ? line(lang, 'Listening… tap to stop', 'सुन रहा हूँ… रोकने के लिए दबाएँ')
            : line(lang, 'Voice — say a page name, it opens', 'आवाज़ — पेज का नाम बोलिए, खुल जाएगा')
        }
        aria-pressed={listening}
        aria-expanded={open}
        onClick={() => {
          if (listening) {
            listenRef.current?.stop()
            setListening(false)
            return
          }
          startListening()
        }}
        style={listening ? undefined : { background: 'linear-gradient(135deg,#0b3b36,#0e574c)' }}
        className={`pressable relative flex h-12 min-w-12 items-center justify-center gap-1.5 rounded-full outline-none transition focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 ${
          showLabel ? 'min-[600px]:px-4' : ''
        } ${
          listening
            ? 'bg-destructive text-white'
            : 'text-white shadow-[0_14px_28px_-16px_rgba(11,59,54,0.8)] ring-1 ring-[#c6922a]/60 hover:bg-sw-forest-deep'
        }`}
      >
        {listening && (
          <span
            aria-hidden
            className="absolute inset-0 rounded-full bg-destructive/40 motion-safe:animate-ping"
          />
        )}
        <span className="relative flex items-center gap-1.5">
          <Mic className={`h-5 w-5 ${listening ? 'motion-safe:animate-pulse' : ''}`} aria-hidden />
          {showLabel && (
            <span className="hidden text-base font-semibold min-[600px]:inline">
              {line(lang, 'Voice', 'आवाज़')}
            </span>
          )}
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${listening ? 'bg-white' : 'bg-[#e3b959]'}`} />
        </span>
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={line(lang, 'Voice navigation', 'आवाज़ से पेज खोलें')}
          style={{ width: 'min(calc(100vw - 2rem),22rem)', transform: panelShift ? `translateX(${panelShift}px)` : undefined }}
          className={`absolute top-[calc(100%+0.5rem)] z-50 max-h-[calc(100dvh-9.5rem)] overflow-y-auto overscroll-contain rounded-sheet border border-sw-hairline bg-sw-card p-4 pb-5 text-sw-ink shadow-float ${
            align === 'start' ? 'start-0' : 'end-0'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="flex items-center gap-2 text-base font-bold text-sw-forest">
              {listening ? (
                <>
                  <span aria-hidden className="flex items-end gap-1">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="w-1 rounded-full bg-destructive motion-safe:animate-bounce"
                        style={{ height: `${10 + i * 5}px`, animationDelay: `${i * 120}ms` }}
                      />
                    ))}
                  </span>
                  {line(lang, 'Listening…', 'सुन रहा हूँ…')}
                </>
              ) : (
                line(lang, 'Say a page name — it opens', 'पेज का नाम बोलिए — खुल जाएगा')
              )}
            </p>
            <button
              type="button"
              aria-label={line(lang, 'Close voice panel', 'आवाज़ पैनल बंद करो')}
              className="grid size-12 shrink-0 place-items-center rounded-full outline-none hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              onClick={close}
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>

          <div aria-live="polite">
            {heard && (
              <p className="mt-1 text-base font-semibold">
                {line(lang, `You said: ${heard}`, `आपने कहा: ${heard}`)}
              </p>
            )}
            {message && <p className="mt-1 text-base leading-relaxed text-sw-muted">{message}</p>}
          </div>

          {emergency && (
            <a
              href="tel:112"
              className="pressable mt-3 flex min-h-14 items-center justify-center gap-2 rounded-full bg-destructive px-4 text-lg font-bold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/50"
            >
              <Phone className="h-6 w-6" aria-hidden /> 112 — {line(lang, 'Call now', 'अभी कॉल करें')}
            </a>
          )}

          <div className="mt-3 flex flex-wrap gap-1.5">
            {examples.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => handleTranscript(ex)}
                className="pressable inline-flex min-h-12 items-center rounded-full border border-sw-hairline bg-sw-cream px-3.5 text-sm font-semibold text-sw-forest outline-none transition hover:bg-sw-mint focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
              >
                {ex}
              </button>
            ))}
          </div>

          <form
            className="mt-3 flex gap-2"
            onSubmit={(ev) => {
              ev.preventDefault()
              if (typed.trim()) {
                handleTranscript(typed.trim())
                setTyped('')
              }
            }}
          >
            <input
              value={typed}
              onChange={(ev) => setTyped(ev.target.value)}
              placeholder={line(lang, 'Type: doctor…', 'लिखिए: डॉक्टर…')}
              aria-label={line(lang, 'Type a page name', 'पेज का नाम लिखिए')}
              className="min-h-12 min-w-0 flex-1 rounded-[0.75rem] border border-input bg-sw-card px-4 text-base outline-none focus:ring-2 focus:ring-sw-olive/50"
            />
            <button
              type="submit"
              className="pressable min-h-12 shrink-0 rounded-full bg-sw-forest px-4 font-semibold text-white outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60"
            >
              {line(lang, 'Open', 'खोलो')}
            </button>
          </form>

          {replyNote ? (
            <p role="note" className="mt-3 rounded-card bg-sw-sage/70 px-3 py-2 text-sm font-semibold leading-relaxed text-sw-forest">
              {replyNote}
            </p>
          ) : null}

          <p className="mt-3 text-sm leading-snug text-sw-muted">
            {line(
              lang,
              'Voice uses your browser’s speech recognition (needs mic permission and internet in Chrome). Our code sends no audio anywhere; it only opens the page you name. Orders and payments are never done by voice.',
              'आवाज़ आपके ब्राउज़र की स्पीच पहचान से चलती है (Chrome में माइक अनुमति और इंटरनेट चाहिए)। हमारा कोड कोई ऑडियो कहीं नहीं भेजता; यह सिर्फ़ आपके बोले पेज को खोलता है। ऑर्डर और भुगतान आवाज़ से कभी नहीं होते।',
            )}
          </p>
        </div>
      )}
    </div>
  )
}
