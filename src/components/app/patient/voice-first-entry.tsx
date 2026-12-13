'use client'

// Voice-first entry (papa correction 2026-12-13): voice is FOR people who
// cannot operate a phone — speak your need first, no login wall. Login is
// asked only when the request must be posted, with spoken guidance, and the
// confirmed need resumes after login (sessionStorage pending intent).
// Skilled users keep normal navigation below/around this hero.
import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Mic, MicOff, Check, X, Volume2, Pill, Stethoscope, FlaskConical, Phone } from 'lucide-react'
import { useAppStore, type Lang } from '@/store/app-store'
import { emergencyLine, listenErrorLine } from '@/lib/voice/commands'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import { useT } from '@/components/app/common/use-t'
import { parseVoiceIntent, type ParsedVoice } from '@/lib/voice/intent'
import { PENDING_VOICE_KEY } from '@/lib/voice/pending'
import { listenOnce, speak, stopSpeaking, recognitionSupported, type ListenHandle } from '@/lib/voice/speech'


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
  const phaseRef = React.useRef(phase)
  React.useEffect(() => { phaseRef.current = phase })
  React.useEffect(() => {
    setSupported(recognitionSupported())
    return () => { listenRef.current?.stop(); stopSpeaking() }
  }, [])

  const say = React.useCallback((text: string, thenListen = false) => {
    setMessage(text)
    speak(text, lang, {
      onEnd: () => {
        if (thenListen && recognitionSupported() && phaseRef.current === 'confirm') startListening('answer')
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang])

  function startListening(context: 'request' | 'answer') {
    if (!recognitionSupported()) { setSupported(false); say(t('voice.hero.unsupported')); return }
    stopSpeaking()
    if (context === 'request') { setPhase('listening'); phaseRef.current = 'listening'; setMessage(t('voice.hero.listening')) }
    listenRef.current = listenOnce({
      lang,
      onInterim: setHeard,
      onFinal: (text) => handle(text, context),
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
    if (!parsed) return
    listenRef.current?.stop()
    try { sessionStorage.setItem(PENDING_VOICE_KEY, JSON.stringify(parsed)) } catch { /* ignore */ }
    // Login only now, when posting is needed — spoken guidance first.
    say(t('voice.entry.loginGuide'))
    setTimeout(() => router.push('/login?next=%2Fapp%2Fvoice-order'), 1800)
  }

  function cancel() {
    listenRef.current?.stop()
    setParsed(null); setPhase('idle'); phaseRef.current = 'idle'
    say(t('voice.hero.cancelled'))
  }

  const Icon = parsed?.intent === 'lab-test' ? FlaskConical : parsed?.intent === 'doctor' || phase === 'symptom' ? Stethoscope : Pill

  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <button
        type="button"
        onClick={() => (phase === 'listening' ? (listenRef.current?.stop(), setPhase('idle')) : startListening('request'))}
        aria-label={phase === 'listening' ? t('voice.hero.listening') : t('voice.entry.button')}
        aria-pressed={phase === 'listening'}
        className={`flex h-44 w-44 items-center justify-center rounded-full border-4 shadow-xl transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring ${
          phase === 'listening' ? 'animate-pulse border-destructive/40 bg-destructive text-white' : 'border-primary bg-primary text-primary-foreground hover:bg-primary/90'
        }`}
      >
        {phase === 'listening' ? <MicOff className="h-20 w-20" aria-hidden /> : <Mic className="h-20 w-20" aria-hidden />}
      </button>
      <div className="text-3xl font-bold">{t('voice.entry.button')}</div>
      <p className="max-w-md text-lg text-muted-foreground">{t('voice.entry.sub')}</p>
      <p className="text-base font-medium text-primary">{t('voice.entry.noLogin')}</p>
      {!supported && <p className="max-w-md rounded-lg bg-secondary p-3 text-base">{t('voice.hero.unsupported')}</p>}
      {message && (
        <div aria-live="polite" className="flex max-w-xl items-start gap-3 rounded-xl border border-border bg-background p-5 text-left">
          <Volume2 className="mt-1 h-7 w-7 shrink-0 text-primary" aria-hidden />
          <p className="text-xl leading-relaxed">{message}</p>
        </div>
      )}
      {heard && phase !== 'idle' && <p className="text-base text-muted-foreground">{t('voice.readback.heard', { text: heard })}</p>}
      {phase === 'confirm' && parsed && (
        <div className="w-full max-w-xl space-y-4 rounded-xl border-2 border-primary/40 bg-background p-5">
          <Icon className="mx-auto h-12 w-12 text-primary" aria-hidden />
          <div className="text-2xl font-semibold">{parsed.item || ''}{parsed.quantity > 1 ? ` × ${parsed.quantity}` : ''}</div>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={confirm} className="min-h-16 rounded-lg bg-primary text-xl font-semibold text-primary-foreground">
              <Check className="mr-2 inline h-7 w-7" aria-hidden />{t('voice.hero.yes')}
            </button>
            <button type="button" onClick={cancel} className="min-h-16 rounded-lg border border-border text-xl font-semibold">
              <X className="mr-2 inline h-7 w-7" aria-hidden />{t('voice.hero.no')}
            </button>
          </div>
        </div>
      )}
      {phase === 'symptom' && (
        <div className="w-full max-w-xl space-y-3 rounded-xl border-2 border-border bg-background p-5">
          <Stethoscope className="mx-auto h-12 w-12 text-warning" aria-hidden />
          <div className="text-2xl font-semibold">{t('voice.hero.symptomTitle')}</div>
          <p className="text-lg">{t('voice.hero.symptomBody')}</p>
          <button type="button" onClick={() => { setParsed({ intent: 'doctor', quantity: 1, quantityExplicit: false, confidence: 1, needsClarification: false, symptomOnly: true }); setPhase('confirm'); phaseRef.current = 'confirm'; say(`${t('voice.hero.confirmDoctor')} ${t('voice.hero.sayYesNo')}`, true) }} className="min-h-16 w-full rounded-lg bg-primary text-xl font-semibold text-primary-foreground">
            {t('voice.hero.symptomDoctor')}
          </button>
          <button type="button" onClick={cancel} className="min-h-14 w-full text-lg">{t('voice.hero.no')}</button>
        </div>
      )}
      {phase === 'emergency' && (
        <div className="w-full max-w-xl space-y-3 rounded-xl border-2 border-destructive/50 bg-background p-5">
          <Phone className="mx-auto h-12 w-12 text-destructive" aria-hidden />
          <p className="text-xl font-semibold">{emergencyLine(lang)}</p>
          <a href="tel:112" className="flex min-h-16 items-center justify-center gap-2 rounded-lg bg-destructive text-2xl font-bold text-white">
            <Phone className="h-7 w-7" aria-hidden /> 112
          </a>
          <button type="button" onClick={cancel} className="min-h-14 w-full text-lg">{t('voice.hero.no')}</button>
        </div>
      )}
      <form className="flex w-full max-w-xl gap-2 pt-1" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { handle(typed.trim(), 'request'); setTyped('') } }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('voice.hero.typedPlaceholder')} aria-label={t('voice.hero.typedPlaceholder')} className="min-h-14 flex-1 rounded-lg border border-border bg-background px-4 text-lg" />
        <button type="submit" className="min-h-14 rounded-lg border border-border px-5 text-lg font-medium">{t('voice.hero.typedButton')}</button>
      </form>
    </div>
  )
}
