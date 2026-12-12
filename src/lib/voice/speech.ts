// Web Speech engine: recognition + TTS in the patient's selected language.
//
// Honest support note: SpeechRecognition ships mainly in Chrome / Edge and
// Android Chrome (often server-backed, needs network + mic permission).
// Firefox and iOS Safari do not expose it reliably — callers MUST offer the
// typed fallback (VoiceHeroFlow does). speechSynthesis (readback) is much
// more widely available, but Indic voices depend on the device; we pick the
// closest installed voice and otherwise let the OS default speak.
//
// Transcripts are never logged or sent anywhere by this module.

export const SPEECH_LOCALES: Record<string, string> = {
  hi: 'hi-IN', mr: 'mr-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN',
  kn: 'kn-IN', ml: 'ml-IN', gu: 'gu-IN', pa: 'pa-IN', or: 'or-IN',
  as: 'as-IN', ur: 'ur-IN', en: 'en-IN',
}

export function speechLocale(lang: string | null | undefined): string {
  if (!lang) return 'hi-IN'
  const base = lang.toLowerCase().split('-')[0]
  return SPEECH_LOCALES[base] || 'hi-IN'
}

interface RecognitionResultLike {
  isFinal: boolean
  0: { transcript: string; confidence?: number }
}
interface RecognitionEventLike {
  results: ArrayLike<RecognitionResultLike>
}
interface RecognitionLike {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  onresult: ((e: RecognitionEventLike) => void) | null
  onerror: ((e: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

function recognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as Record<string, unknown>
  const ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
    | (new () => RecognitionLike)
    | undefined
  return ctor || null
}

export function recognitionSupported(): boolean {
  return recognitionCtor() !== null
}

export function ttsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export type ListenError = 'unsupported' | 'denied' | 'no-speech' | 'network' | 'aborted' | 'unknown'

export interface ListenHandle {
  stop: () => void
}

/**
 * Listen once for a single utterance. Interim transcripts stream via
 * onInterim; resolves through onFinal with the best transcript. Errors are
 * classified so the UI can show the typed fallback instead of a dead end.
 */
export function listenOnce(opts: {
  lang: string
  onInterim?: (text: string) => void
  onFinal: (text: string) => void
  onError: (error: ListenError) => void
  onEnd?: () => void
}): ListenHandle {
  const Ctor = recognitionCtor()
  if (!Ctor) {
    opts.onError('unsupported')
    return { stop: () => {} }
  }
  const rec = new Ctor()
  rec.lang = speechLocale(opts.lang)
  rec.interimResults = true
  rec.continuous = false
  rec.maxAlternatives = 1
  let settled = false
  let lastInterim = ''
  rec.onresult = (e) => {
    let interim = ''
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) {
        if (!settled) {
          settled = true
          opts.onFinal(r[0].transcript.trim())
        }
      } else {
        interim += r[0].transcript
      }
    }
    if (interim) {
      lastInterim = interim
      opts.onInterim?.(interim)
    }
  }
  rec.onerror = (e) => {
    if (settled) return
    settled = true
    const code = e.error || ''
    // A final-ish interim with a trailing error is still usable speech.
    if ((code === 'no-speech' || code === 'aborted') && lastInterim.trim()) {
      opts.onFinal(lastInterim.trim())
      return
    }
    opts.onError(
      code === 'not-allowed' || code === 'service-not-allowed'
        ? 'denied'
        : code === 'no-speech'
          ? 'no-speech'
          : code === 'network'
            ? 'network'
            : code === 'aborted'
              ? 'aborted'
              : 'unknown',
    )
  }
  rec.onend = () => {
    if (!settled && lastInterim.trim()) {
      settled = true
      opts.onFinal(lastInterim.trim())
    }
    opts.onEnd?.()
  }
  try {
    rec.start()
  } catch {
    if (!settled) {
      settled = true
      opts.onError('unknown')
    }
  }
  return {
    stop: () => {
      try { rec.stop() } catch { /* already stopped */ }
    },
  }
}

/** Speak text in the selected language (best installed voice). */
export function speak(text: string, lang: string, opts?: { onEnd?: () => void }): void {
  if (!ttsSupported() || !text.trim()) {
    opts?.onEnd?.()
    return
  }
  const locale = speechLocale(lang)
  window.speechSynthesis.cancel()
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = locale
  utterance.rate = 0.95
  const voices = window.speechSynthesis.getVoices()
  const voice =
    voices.find((v) => v.lang?.toLowerCase() === locale.toLowerCase()) ||
    voices.find((v) => v.lang?.toLowerCase().startsWith(locale.split('-')[0].toLowerCase()))
  if (voice) utterance.voice = voice
  if (opts?.onEnd) {
    utterance.onend = () => opts.onEnd?.()
    utterance.onerror = () => opts.onEnd?.()
  }
  window.speechSynthesis.speak(utterance)
}

export function stopSpeaking(): void {
  if (ttsSupported()) window.speechSynthesis.cancel()
}
