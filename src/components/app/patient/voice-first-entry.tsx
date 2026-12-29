'use client'

// Voice-first entry (papa correction 2026-12-13): voice is FOR people who
// cannot operate a phone — speak your need first, no login wall. Login is
// asked only when the request must be posted, with spoken guidance, and the
// confirmed need resumes after login (sessionStorage pending intent).
// Skilled users keep normal navigation below/around this hero.
import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Mic, Check, X, Volume2, Pill, Stethoscope, FlaskConical, Phone } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { emergencyLine, listenErrorLine } from '@/lib/voice/commands'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import { useT } from '@/components/app/common/use-t'
import { parseVoiceIntent, type ParsedVoice } from '@/lib/voice/intent'
import { PENDING_VOICE_KEY } from '@/lib/voice/pending'
import { listenOnce, speak, stopSpeaking, recognitionSupported, type ListenHandle } from '@/lib/voice/speech'
import { Eyebrow } from '@/components/design/eyebrow'
import { FrostedCard } from '@/components/design/frosted-card'
import { Sticker } from '@/components/design/sticker'

type Phase = 'idle' | 'listening' | 'confirm' | 'symptom' | 'emergency'

export function VoiceFirstEntry() {
  const t = useT()
  const router = useRouter()
  const lang = useAppStore((s) => s.lang) as string
  const setLang = useAppStore((s) => s.setLang)
  const [phase, setPhase] = React.useState<Phase>('idle')
  const [message, setMessage] = React.useState('')
  const [heard, setHeard] = React.useState('')
  const [parsed, setParsed] = React.useState<ParsedVoice | null>(null)
  const [typed, setTyped] = React.useState('')
  const [supported, setSupported] = React.useState(true)
  const listenRef = React.useRef<ListenHandle | null>(null)
  const startListeningRef = React.useRef<(c: 'request' | 'answer') => void>(() => {})
  const handleRef = React.useRef<(text: string, c: 'request' | 'answer') => void>(() => {})
  const phaseRef = React.useRef(phase)
  const confirmingRef = React.useRef(false)
  React.useEffect(() => { phaseRef.current = phase })
  React.useEffect(() => {
    setSupported(recognitionSupported())
    return () => { listenRef.current?.stop(); stopSpeaking() }
  }, [])

  const say = React.useCallback((text: string, thenListen = false) => {
    setMessage(text)
    speak(text, lang, {
      onEnd: () => {
        if (thenListen && recognitionSupported() && phaseRef.current === 'confirm') startListeningRef.current('answer')
      },
    })
  }, [lang])

  function startListening(context: 'request' | 'answer') {
    if (!recognitionSupported()) { setSupported(false); say(t('voice.hero.unsupported')); return }
    stopSpeaking()
    if (context === 'request') { setPhase('listening'); phaseRef.current = 'listening'; setMessage(t('voice.hero.listening')) }
    listenRef.current = listenOnce({
      lang,
      onInterim: setHeard,
      onFinal: (text) => handleRef.current(text, context),
      onError: (error) => {
        if (error === 'aborted') return
        if (context === 'answer') { say(t('voice.hero.sayYesNo')); return }
        setPhase('idle'); phaseRef.current = 'idle'
        say(error === 'denied' ? t('voice.hero.denied') : error === 'unsupported' ? t('voice.hero.unsupported') : error === 'network' ? listenErrorLine('network', lang) : t('voice.hero.noSpeech'))
      },
    })
  }

  function handle(text: string, context: 'request' | 'answer') {
    setHeard(text)
    const result = parseVoiceIntent(text)
    if (result.intent === 'emergency') {
      listenRef.current?.stop()
      setParsed(result); setPhase('emergency'); phaseRef.current = 'emergency'
      say(emergencyLine(lang)); return
    }
    if (context === 'answer') {
      if (result.intent === 'confirm') return confirm()
      if (result.intent === 'cancel') return cancel()
      say(t('voice.hero.sayYesNo'), true); return
    }
    if (result.intent === 'symptom') {
      setParsed(result); setPhase('symptom'); phaseRef.current = 'symptom'
      say(`${t('voice.hero.symptomTitle')}. ${t('voice.hero.symptomBody')}`); return
    }
    if (result.intent === 'unknown' || result.needsClarification || result.intent === 'confirm' || result.intent === 'cancel') {
      setPhase('idle'); phaseRef.current = 'idle'; say(t('voice.hero.clarify')); return
    }
    // Voice navigation: jo bole vo khule — open immediately, spoken confirmation.
    if (result.intent === 'navigate' && result.target) {
      const routes: Record<string,string> = { home:'/', login:'/login', help:'/help', 'find-medicine':'/medicines', pharmacies:'/pharmacies', doctors:'/doctors', labs:'/app/labs', orders:'/app/orders', cart:'/app/cart', prescriptions:'/app/prescriptions', profile:'/app/profile', appointments:'/app/appointments', records:'/app/records', refills:'/app/refills', 'request-list':'/app/requests' }
      if (result.target === 'language' && result.language) {
        const code = result.language as Lang
        chooseLanguage(code, setLang, false)
        const confirmText = code === 'hi' ? 'हिंदी हो गई। अब हिंदी में बोलिए।' : code === 'en' ? 'English is on. Speak in English now.' : 'Language changed.'
        setMessage(confirmText); speak(confirmText, code); return
      }
      say(t('voice.hero.confirmNav'))
      setTimeout(() => router.push(routes[result.target!] || '/'), 900)
      return
    }
    setParsed(result); setPhase('confirm'); phaseRef.current = 'confirm'
    const confirmText =
      result.intent === 'medicine' ? `${t('voice.hero.confirmMedicine', { item: result.item || '', qty: result.quantity })} ${t('voice.hero.rxNote')}`
      : result.intent === 'lab-test' ? t('voice.hero.confirmLab', { item: result.item || '' })
      : result.intent === 'doctor' ? t('voice.hero.confirmDoctor')
      : result.intent === 'refill' ? t('voice.hero.confirmRefill')
      : t('voice.hero.confirmNav')
    say(`${confirmText} ${t('voice.hero.sayYesNo')}`, true)
  }

  function confirm() {
    if (!parsed || confirmingRef.current) return
    confirmingRef.current = true
    listenRef.current?.stop()
    try { sessionStorage.setItem(PENDING_VOICE_KEY, JSON.stringify(parsed)) } catch { /* ignore */ }
    // Login only now, when posting is needed — spoken guidance first.
    say(t('voice.entry.loginGuide'))
    setTimeout(() => router.push('/login?next=%2Fapp%2Fvoice-order'), 1800)
  }

  function cancel() {
    confirmingRef.current = false
    listenRef.current?.stop()
    setParsed(null); setPhase('idle'); phaseRef.current = 'idle'
    say(t('voice.hero.cancelled'))
  }

  React.useEffect(() => {
    startListeningRef.current = startListening
    handleRef.current = handle
  })

  const Icon = parsed?.intent === 'lab-test' ? FlaskConical : parsed?.intent === 'doctor' || phase === 'symptom' ? Stethoscope : Pill

  return (
    <div className="flex flex-col items-center gap-5 text-center text-sw-ink">
      <section className="w-full p-focal-mint px-5 py-7 sm:px-8 sm:py-9">
        <Eyebrow className="justify-center">{t('pat2.voice.eyebrow')}</Eyebrow>
        <div className="relative mx-auto mt-6 size-32 sm:size-36">
          {phase === 'listening' && (
            <span aria-hidden className="mic-orb-ring absolute inset-0 rounded-full border-4 border-sw-olive/50" />
          )}
          <button
            type="button"
            onClick={() => (phase === 'listening' ? (listenRef.current?.stop(), setPhase('idle')) : startListening('request'))}
            aria-label={phase === 'listening' ? t('voice.hero.listening') : t('voice.entry.button')}
            aria-pressed={phase === 'listening'}
            className={`relative flex size-32 items-center sm:size-36 justify-center rounded-full shadow-[0_24px_48px_-20px_rgb(7_39_28/0.55)] transition-[color,background-color,border-color,transform] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sw-olive/60 ${
              phase === 'listening'
                ? 'bg-sw-lime text-sw-forest'
                : 'bg-sw-forest text-sw-lime hover:bg-sw-forest-deep'
            } motion-safe:active:scale-[0.99]`}
          >
            <Mic className={`h-14 w-14 sm:h-16 sm:w-16 ${phase === 'listening' ? 'animate-pulse' : ''}`} aria-hidden />
          </button>
        </div>
        <h2 className="mt-6 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
          {t('voice.entry.button')}
        </h2>
        <p className="mx-auto mt-2 max-w-md text-lg leading-relaxed text-sw-muted">{t('voice.entry.sub')}</p>
        {/* Long sentence, not a chip label: it must wrap inside the
            card — nowrap clipped it past the phone edge (421/390px,
            re-audit round 2 HIGH). */}
        <Sticker tone="lime" className="mt-4 max-w-full whitespace-normal rounded-card px-4 py-2 text-center leading-snug">{t('voice.entry.noLogin')}</Sticker>
        {!supported && (
          <p className="mx-auto mt-4 max-w-md rounded-card bg-sw-card p-4 text-base leading-relaxed text-sw-forest">
            {t('voice.hero.unsupported')}
          </p>
        )}
      </section>

      {/* Persistent live region (always mounted) — see voice-hero. */}
      <span className="sr-only" role="status" aria-live="polite">{message}</span>
      {message && (
        <FrostedCard padding="lg" className="w-full max-w-xl rounded-card text-start">
          <div className="flex items-start gap-3">
            <Volume2 className="mt-1 h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
            <p className="text-xl leading-relaxed">{message}</p>
          </div>
        </FrostedCard>
      )}
      {heard && phase !== 'idle' && <p className="text-base text-sw-muted">{t('voice.readback.heard', { text: heard })}</p>}

      {phase === 'confirm' && parsed && (
        <section className="w-full max-w-xl space-y-5 p-card p-6 sm:p-8">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <Icon className="h-8 w-8" aria-hidden />
          </span>
          <div className="text-3xl font-semibold text-sw-forest">{parsed.item || ''}{parsed.quantity > 1 ? ` × ${parsed.quantity}` : ''}</div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={confirm} className="min-h-16 rounded-full bg-sw-forest text-xl font-semibold text-sw-cream transition-[color,background-color,border-color,transform] hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99]">
              <Check className="me-2 inline h-7 w-7" aria-hidden />{t('voice.hero.yes')}
            </button>
            <button type="button" onClick={cancel} className="min-h-16 rounded-full border border-sw-hairline bg-sw-card text-xl font-semibold text-sw-forest transition-[color,background-color,border-color,transform] hover:bg-sw-sage focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]">
              <X className="me-2 inline h-7 w-7" aria-hidden />{t('voice.hero.no')}
            </button>
          </div>
        </section>
      )}
      {phase === 'symptom' && (
        <section className="w-full max-w-xl space-y-4 p-card p-6 sm:p-8">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <Stethoscope className="h-8 w-8" aria-hidden />
          </span>
          <div className="text-2xl font-semibold text-sw-forest">{t('voice.hero.symptomTitle')}</div>
          <p className="text-lg leading-relaxed text-sw-muted">{t('voice.hero.symptomBody')}</p>
          <button type="button" onClick={() => { setParsed({ intent: 'doctor', quantity: 1, quantityExplicit: false, confidence: 1, needsClarification: false, symptomOnly: true }); setPhase('confirm'); phaseRef.current = 'confirm'; say(`${t('voice.hero.confirmDoctor')} ${t('voice.hero.sayYesNo')}`, true) }} className="min-h-16 w-full rounded-full bg-sw-forest text-xl font-semibold text-sw-cream transition-[color,background-color,border-color,transform] hover:bg-sw-forest-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 motion-safe:active:scale-[0.99]">
            {t('voice.hero.symptomDoctor')}
          </button>
          <button type="button" onClick={cancel} className="min-h-14 w-full rounded-full text-lg font-semibold text-sw-forest transition-colors hover:bg-sw-sage">{t('voice.hero.no')}</button>
        </section>
      )}
      {phase === 'emergency' && (
        <section className="w-full max-w-xl space-y-4 rounded-card border-2 border-destructive/50 bg-sw-card p-6 sm:p-8">
          <Phone className="mx-auto h-12 w-12 text-destructive" aria-hidden />
          <p className="text-xl font-semibold leading-relaxed">{emergencyLine(lang)}</p>
          <a href="tel:112" className="flex min-h-16 items-center justify-center gap-2 rounded-full bg-destructive text-2xl font-bold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/40">
            <Phone className="h-7 w-7" aria-hidden /> 112
          </a>
          <button type="button" onClick={cancel} className="min-h-14 w-full rounded-full text-lg font-semibold text-sw-forest transition-colors hover:bg-sw-sage">{t('voice.hero.no')}</button>
        </section>
      )}
      <form className="flex w-full max-w-xl items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card p-1.5" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { handle(typed.trim(), 'request'); setTyped('') } }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('voice.hero.typedPlaceholder')} aria-label={t('voice.hero.typedPlaceholder')} className="min-h-12 min-w-0 flex-1 bg-transparent px-4 text-lg text-sw-ink outline-none placeholder:text-sw-muted" />
        <button type="submit" className="min-h-14 shrink-0 rounded-full bg-sw-sage px-4 text-lg sm:px-6 font-semibold text-sw-forest transition-[color,background-color,border-color,transform] hover:bg-sw-mint focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.99]">{t('voice.hero.typedButton')}</button>
      </form>
    </div>
  )
}
