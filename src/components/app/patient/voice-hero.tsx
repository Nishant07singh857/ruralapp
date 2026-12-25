'use client'

// Voice hero flow — papa's principle: "jo insan ko app nhi chalne aata hai
// unke liye hai" (this app is FOR people who cannot operate apps).
// Zero-learning: one giant mic, spoken guidance at every step in the
// patient's language, icon-first big buttons, typing never required,
// spoken confirmations before anything is posted, home always visible,
// errors spoken in simple words (never codes). See docs/ZERO_LEARNING.md.
//
// Flow: speak -> big confirmation card + spoken readback -> "haan"/tap ->
// POST /medicine-requests (existing broadcast) -> poll/realtime offers ->
// best offer read aloud -> voice/tap confirm -> existing select API ->
// cart -> checkout screen, where payment needs its own explicit tap
// (never voice-only payment). Schedule H/H1/X gating stays server-side;
// this UI never promises a medicine will be given.

import * as React from 'react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api, paiseOf } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Mic, Loader2, Volume2, Pill, FlaskConical, Stethoscope, RefreshCcw, Home, Check, X, Store, Phone } from 'lucide-react'
import { parseVoiceIntent, GENERIC_CONSULT_REQUEST, type ParsedVoice } from '@/lib/voice/intent'
import { resolveVoiceNavigation, emergencyLine, listenErrorLine, openedLine, blockedLine } from '@/lib/voice/commands'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import type { Lang } from '@/store/app-store'
import { listenOnce, speak, stopSpeaking, recognitionSupported, type ListenHandle } from '@/lib/voice/speech'
import { useRealtimeRequests } from '@/components/app/realtime-provider'
import { Currency } from '@/components/app/common/states'
import { PENDING_VOICE_KEY, VOICE_AUTOSTART_KEY } from '@/lib/voice/pending'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { FrostedCard } from '@/components/design/frosted-card'

type Phase = 'idle' | 'listening' | 'confirm' | 'symptom' | 'emergency' | 'posting' | 'waiting' | 'offer' | 'done'

interface Offer {
  id: string
  pharmacyId: string
  pharmacy: { name: string }
  status: string
  price: number | null
  rank?: number | null
}

const ELIGIBLE = ['AVAILABLE', 'PARTIALLY_AVAILABLE', 'CAN_SOURCE']
export { VOICE_AUTOSTART_KEY }
const ONBOARDED_KEY = 'swasth-voice-onboarded'

// No silent fallback city (item 27): null means "ask for location",
// never broadcast a request from a default location.
function getCoords(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve(null)
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { timeout: 5000, maximumAge: 60000 },
    )
  })
}

export function VoiceHeroFlow() {
  const t = useT()
  const lang = useAppStore((s) => s.lang) as string
  const setLang = useAppStore((s) => s.setLang)
  const session = useAppStore((s) => s.session)
  const setView = useAppStore((s) => s.setView)
  const addToCart = useAppStore((s) => s.addToCart)

  const [phase, setPhase] = React.useState<Phase>('idle')
  const [message, setMessage] = React.useState('')
  const [heard, setHeard] = React.useState('')
  const [parsed, setParsed] = React.useState<ParsedVoice | null>(null)
  const [typed, setTyped] = React.useState('')
  const [requestId, setRequestId] = React.useState<string | null>(null)
  const [offer, setOffer] = React.useState<Offer | null>(null)
  const [supported, setSupported] = React.useState(true)
  const [showOnboarding, setShowOnboarding] = React.useState(false)

  const listenRef = React.useRef<ListenHandle | null>(null)
  const pollRef = React.useRef<ReturnType<typeof setInterval> | null>(null)
  const phaseRef = React.useRef(phase)
  const clarifyRef = React.useRef(0)
  const postingRef = React.useRef(false)
  const selectingRef = React.useRef(false)
  const startListeningRef = React.useRef<(c: 'request' | 'answer') => void>(() => {})
  const handleRef = React.useRef<(text: string, c: 'request' | 'answer') => void>(() => {})
  const confirmRef = React.useRef<() => Promise<void>>(async () => {})
  const cancelRef = React.useRef<() => void>(() => {})

  const say = React.useCallback((text: string, thenListenAnswer = false) => {
    setMessage(text)
    speak(text, lang, {
      onEnd: () => {
        if (thenListenAnswer && recognitionSupported() &&
            (phaseRef.current === 'confirm' || phaseRef.current === 'offer')) {
          startListeningRef.current('answer')
        }
      },
    })
  }, [lang])

  React.useEffect(() => { phaseRef.current = phase })

  React.useEffect(() => () => {
    listenRef.current?.stop()
    stopSpeaking()
    if (pollRef.current) clearInterval(pollRef.current)
  }, [])

  function startListening(context: 'request' | 'answer') {
    // (assigned to startListeningRef below for the autostart effect)
    if (!recognitionSupported()) {
      setSupported(false)
      say(t('voice.hero.unsupported'))
      return
    }
    stopSpeaking()
    setPhase(context === 'answer' ? phaseRef.current : 'listening')
    if (context === 'request') setMessage(t('voice.hero.listening'))
    listenRef.current = listenOnce({
      lang,
      onInterim: (text) => setHeard(text),
      onFinal: (text) => handleRef.current(text, context),
      onError: (error) => {
        if (error === 'aborted') {
          if (phaseRef.current === 'listening') setPhase('idle')
          return
        }
        if (context === 'answer') {
          // No answer heard: buttons remain; never guess a yes.
          say(t('voice.hero.sayYesNo'))
          return
        }
        setPhase('idle')
        // Each failure gets its own simple spoken reason (network is not
        // "I could not hear you" — the fix is different).
        say(error === 'denied' ? t('voice.hero.denied')
          : error === 'unsupported' ? t('voice.hero.unsupported')
          : error === 'network' ? listenErrorLine('network', lang)
          : t('voice.hero.noSpeech'))
      },
      onEnd: () => {
        if (phaseRef.current === 'listening') setPhase('idle')
      },
    })
  }

  function handleTranscript(text: string, context: 'request' | 'answer') {
    setHeard(text)
    const result = parseVoiceIntent(text)
    // Emergency overrides even a pending haan/nahi.
    if (result.intent === 'emergency') {
      listenRef.current?.stop()
      if (pollRef.current) clearInterval(pollRef.current)
      setParsed(result)
      setPhase('emergency')
      phaseRef.current = 'emergency'
      say(emergencyLine(lang))
      return
    }
    if (result.intent === 'back') {
      listenRef.current?.stop()
      window.history.back()
      return
    }
    // Language switch is immediate, confirmed in the new language.
    if (result.intent === 'navigate' && result.target === 'language' && result.language) {
      const code = result.language as Lang
      chooseLanguage(code, setLang, false)
      setPhase('idle')
      const confirmText =
        code === 'hi' ? 'हिंदी हो गई। अब हिंदी में बोलिए।'
        : code === 'en' ? 'English is on. Speak in English now.'
        : lang === 'hi' ? 'भाषा बदल गई।' : 'Language changed.'
      setMessage(confirmText)
      speak(confirmText, code)
      return
    }
    // Navigation opens immediately (jo bole vo khule) — no confirm
    // round-trip for simply opening a page. Health requests below still
    // confirm before anything is posted.
    if (result.intent === 'navigate' || result.intent === 'unknown') {
      const nav = resolveVoiceNavigation(text, session?.role)
      if (nav) {
        listenRef.current?.stop()
        if (nav.blocked) {
          setPhase('idle')
          say(blockedLine(nav.entry.labelEn, nav.entry.labelHi, lang, !!session))
          return
        }
        if (nav.entry.view) setView(nav.entry.view as ViewKey)
        else if (nav.entry.path) window.location.assign(nav.entry.path)
        say(openedLine(nav.entry.labelEn, nav.entry.labelHi, lang))
        return
      }
      if (result.intent === 'navigate' && result.target && result.target !== 'language') {
        listenRef.current?.stop()
        setView(result.target as ViewKey)
        return
      }
    }
    if (context === 'answer') {
      if (result.intent === 'confirm') return void confirmRef.current()
      if (result.intent === 'cancel') return cancelRef.current()
      say(t('voice.hero.sayYesNo'), true)
      return
    }
    if (result.intent === 'cancel') return cancelRef.current()
    if (result.intent === 'confirm') {
      say(t('voice.hero.tapMic'))
      setPhase('idle')
      return
    }
    if (result.intent === 'read-aloud') {
      say(message || t('voice.hero.tapMic'))
      setPhase('idle')
      return
    }
    if (result.intent === 'symptom') {
      setParsed(result)
      setPhase('symptom')
      say(`${t('voice.hero.symptomTitle')}. ${t('voice.hero.symptomBody')}`)
      return
    }
    if (result.intent === 'unknown' || result.needsClarification) {
      setPhase('idle')
      clarifyRef.current += 1
      if (clarifyRef.current <= 2 && recognitionSupported()) {
        say(t('voice.hero.clarify'))
        // Re-listen once after the spoken question.
        setTimeout(() => { if (phaseRef.current === 'idle') startListening('request') }, 2600)
      } else {
        say(t('voice.hero.clarify'))
      }
      return
    }
    clarifyRef.current = 0
    setParsed(result)
    setPhase('confirm')
    const confirmText =
      result.intent === 'medicine'
        ? `${t('voice.hero.confirmMedicine', { item: result.item || '', qty: result.quantity })} ${t('voice.hero.rxNote')}`
        : result.intent === 'lab-test'
          ? t('voice.hero.confirmLab', { item: result.item || '' })
          : result.intent === 'doctor'
            ? t('voice.hero.confirmDoctor')
            : result.intent === 'refill'
              ? t('voice.hero.confirmRefill')
              : t('voice.hero.confirmNav')
    // Phase ref must read 'confirm' when speech ends so we listen for haan/nahi.
    phaseRef.current = 'confirm'
    say(`${confirmText} ${t('voice.hero.sayYesNo')}`, true)
  }

  async function postMedicineRequest(item: string, quantity: number, notes?: string) {
    if (postingRef.current) return
    postingRef.current = true
    setPhase('posting')
    say(t('voice.hero.posting'))
    try {
      const coords = await getCoords()
      if (!coords) {
        postingRef.current = false
        setPhase('idle')
        say(t('geo.locationNeededVoice'))
        return
      }
      const data = await api.post<{ request: { id: string } }>('/medicine-requests', {
        medicineName: item,
        quantity,
        radiusKm: 10,
        lat: coords.lat,
        lng: coords.lng,
        pincode: null,
        notes,
      })
      const id = data.request?.id
      if (!id) throw new Error('no request id')
      setRequestId(id)
      setPhase('waiting')
      say(`${t('voice.hero.posted')} ${t('voice.hero.waitingOffers')}`)
      startPolling(id)
    } catch {
      setPhase('idle')
      say(t('voice.hero.errorSimple'))
    } finally {
      postingRef.current = false
    }
  }

  function startPolling(id: string) {
    if (pollRef.current) clearInterval(pollRef.current)
    let tries = 0
    const check = async () => {
      tries += 1
      try {
        const data = await api.get<{ request: { responses: Offer[] } }>(`/medicine-requests/${id}`)
        const offers = (data.request?.responses || [])
          .filter((r) => ELIGIBLE.includes(r.status))
          .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || paiseOf(a.price) - paiseOf(b.price))
        if (offers.length > 0) {
          if (pollRef.current) clearInterval(pollRef.current)
          setOffer(offers[0])
          setPhase('offer')
          phaseRef.current = 'offer'
          say(
            `${t('voice.hero.offerFound', {
              pharmacy: offers[0].pharmacy?.name || '',
              price: Math.round(paiseOf(offers[0].price) / 100),
            })} ${t('voice.hero.sayYesNo')}`,
            true,
          )
          return
        }
      } catch { /* keep polling; simple spoken error only at the end */ }
      if (tries >= 18) {
        if (pollRef.current) clearInterval(pollRef.current)
        setPhase('done')
        say(t('voice.hero.noOffers'))
      }
    }
    pollRef.current = setInterval(check, 5000)
    void check()
  }

  // Realtime nudge: a pharmacy response re-checks offers immediately.
  useRealtimeRequests(React.useCallback(() => {
    if (phaseRef.current === 'waiting' && requestId) startPolling(requestId)
  }, [requestId]))

  async function confirmCurrent() {
    listenRef.current?.stop()
    if (phaseRef.current === 'offer' && offer && requestId && parsed) {
      if (selectingRef.current) return
      selectingRef.current = true
      try {
        await api.post(`/medicine-requests/${requestId}/select`, { responseId: offer.id })
        // Rx gate: authoritative flag from the server, fail closed.
        let rxRequired = true
        try {
          const detail = await api.get<{ request: { prescriptionRequired?: boolean } }>(
            `/medicine-requests/${requestId}`,
          )
          rxRequired = detail.request.prescriptionRequired !== false
        } catch { /* fail closed */ }
        if (!offer.price || paiseOf(offer.price) <= 0) {
          selectingRef.current = false
          say(t('voice.hero.errorSimple'))
          return
        }
        addToCart({
          pharmacyId: offer.pharmacyId,
          pharmacyName: offer.pharmacy?.name || '',
          medicineName: parsed.item || GENERIC_CONSULT_REQUEST,
          quantity: Math.max(1, parsed.quantity),
          price: paiseOf(offer.price),
          prescriptionRequired: rxRequired,
        })
        say(t('voice.hero.checkoutNote'))
        setView('checkout')
      } catch {
        selectingRef.current = false
        say(t('voice.hero.errorSimple'))
      }
      return
    }
    if (!parsed) return
    switch (parsed.intent) {
      case 'medicine':
        if (parsed.item) void postMedicineRequest(parsed.item, parsed.quantity)
        break
      case 'lab-test': setView('labs'); break
      case 'doctor': setView('doctors'); break
      case 'refill': setView('refills'); break
      case 'navigate': {
        // 'language'/'help'/'login' are not ViewKeys — never cast them in.
        const target = parsed.target
        if (target === 'language' && parsed.language) chooseLanguage(parsed.language as Lang, setLang, false)
        else if (target === 'help') setView('support')
        else if (target && target !== 'login') setView(target as ViewKey)
        else setView('home')
        break
      }
      default: setPhase('idle')
    }
  }

  function cancelCurrent() {
    listenRef.current?.stop()
    if (pollRef.current) clearInterval(pollRef.current)
    setParsed(null)
    setOffer(null)
    setPhase('idle')
    say(t('voice.hero.cancelled'))
  }

  function onMicTap() {
    if (phase === 'listening') {
      listenRef.current?.stop()
      setPhase('idle')
      return
    }
    if (showOnboarding) {
      setShowOnboarding(false)
      try { localStorage.setItem(ONBOARDED_KEY, '1') } catch { /* ignore */ }
      const intro = `${t('voice.hero.onboarding1')} ${t('voice.hero.onboarding2')} ${t('voice.hero.onboarding3')}`
      setMessage(intro)
      speak(intro, lang, { onEnd: () => startListening('request') })
      return
    }
    startListening('request')
  }

  const intentIcon =
    parsed?.intent === 'lab-test' ? FlaskConical
    : parsed?.intent === 'doctor' || parsed?.intent === 'symptom' ? Stethoscope
    : parsed?.intent === 'refill' ? RefreshCcw
    : Pill
  const IntentIcon = intentIcon
  const busy = phase === 'posting' || phase === 'waiting'

  React.useEffect(() => {
    startListeningRef.current = startListening
    handleRef.current = handleTranscript
    confirmRef.current = confirmCurrent
    cancelRef.current = cancelCurrent
  })

  React.useEffect(() => {
    setSupported(recognitionSupported())
    try {
      setShowOnboarding(!localStorage.getItem(ONBOARDED_KEY))
      const pending = sessionStorage.getItem(PENDING_VOICE_KEY)
      if (pending) {
        // Spoke need on homepage before login: resume at confirmation.
        sessionStorage.removeItem(PENDING_VOICE_KEY)
        try {
          const parsedPending = JSON.parse(pending) as ParsedVoice
          setParsed(parsedPending)
          // Symptom/emergency resume on their own safe screens — never as
          // a generic "shall I open that?" confirmation.
          if (parsedPending.intent === 'emergency') {
            setPhase('emergency')
            phaseRef.current = 'emergency'
            say(emergencyLine(lang))
            return
          }
          if (parsedPending.intent === 'symptom') {
            setPhase('symptom')
            phaseRef.current = 'symptom'
            say(`${t('voice.hero.symptomTitle')}. ${t('voice.hero.symptomBody')}`)
            return
          }
          setPhase('confirm')
          phaseRef.current = 'confirm'
          const confirmText =
            parsedPending.intent === 'medicine'
              ? `${t('voice.hero.confirmMedicine', { item: parsedPending.item || '', qty: parsedPending.quantity })} ${t('voice.hero.rxNote')}`
              : parsedPending.intent === 'lab-test'
                ? t('voice.hero.confirmLab', { item: parsedPending.item || '' })
                : parsedPending.intent === 'doctor'
                  ? t('voice.hero.confirmDoctor')
                  : parsedPending.intent === 'refill'
                    ? t('voice.hero.confirmRefill')
                    : t('voice.hero.confirmNav')
          say(`${confirmText} ${t('voice.hero.sayYesNo')}`, true)
          return
        } catch { /* fall through to autostart */ }
      }
      if (sessionStorage.getItem(VOICE_AUTOSTART_KEY)) {
        sessionStorage.removeItem(VOICE_AUTOSTART_KEY)
        // Arrived from the giant home/floating mic tap: start listening.
        const id = setTimeout(() => startListeningRef.current('request'), 350)
        return () => clearTimeout(id)
      }
    } catch { /* storage unavailable: manual tap still works */ }
  }, [])

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 pb-24 text-sw-ink">
      {/* Home always visible (zero-learning) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" className="min-h-14 px-5 text-lg" onClick={() => setView('home')}>
          <Home className="h-6 w-6" aria-hidden /> {t('voice.hero.home')}
        </Button>
        <Button
          variant="ghost" className="min-h-14 px-4 text-lg"
          onClick={() => say(message || t('voice.hero.tapMic'))}
          aria-label={t('voice.readback.listen')}
        >
          <Volume2 className="h-6 w-6" aria-hidden /> {t('voice.readback.listen')}
        </Button>
      </div>

      {showOnboarding && (
        <section className="space-y-3 p-card p-5 text-lg leading-relaxed sm:p-6">
          {[t('voice.hero.onboarding1'), t('voice.hero.onboarding2'), t('voice.hero.onboarding3')].map((line, i) => (
            <p key={line} className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-lime text-base font-bold text-sw-forest" aria-hidden>
                {i + 1}
              </span>
              <span>{line}</span>
            </p>
          ))}
        </section>
      )}

      {/* Giant mic on a calm mint field */}
      <section className="p-focal-mint px-5 py-7 text-center sm:px-8 sm:py-9">
        <Eyebrow tone="muted" className="justify-center">{t('pat2.voice.eyebrow')}</Eyebrow>
        <div className="relative mx-auto mt-6 size-32 sm:size-36">
          {phase === 'listening' && (
            <span aria-hidden className="mic-orb-ring absolute inset-0 rounded-full border-4 border-sw-olive/50" />
          )}
          <button
            type="button"
            onClick={onMicTap}
            disabled={busy}
            aria-label={phase === 'listening' ? t('voice.hero.listening') : t('voice.hero.button')}
            aria-pressed={phase === 'listening'}
            className={`relative flex size-32 items-center sm:size-36 justify-center rounded-full shadow-[0_24px_48px_-20px_rgb(7_39_28/0.55)] transition-[color,background-color,border-color,transform] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sw-olive/60 disabled:opacity-60 ${
              phase === 'listening'
                ? 'bg-sw-lime text-sw-forest'
                : 'bg-sw-forest text-sw-lime hover:bg-sw-forest-deep'
            } motion-safe:active:scale-[0.99]`}
          >
            {busy ? <Loader2 className="h-14 w-14 sm:h-16 sm:w-16 animate-spin" aria-hidden />
              : phase === 'listening' ? <Mic className="h-14 w-14 sm:h-16 sm:w-16 motion-safe:animate-pulse" aria-hidden />
              : <Mic className="h-14 w-14 sm:h-16 sm:w-16" aria-hidden />}
          </button>
        </div>
        <h1 className="mt-6 text-[1.75rem] font-medium leading-[1.15] tracking-tight text-sw-forest sm:text-[2.125rem]">
          {t('voice.hero.button')}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-lg leading-relaxed text-sw-muted">{t('voice.hero.sub')}</p>
        {!supported && (
          <p className="mx-auto mt-4 max-w-md rounded-card bg-sw-card p-4 text-base leading-relaxed text-sw-forest">
            {t('voice.hero.unsupported')}
          </p>
        )}
      </section>

      {/* Persistent live region: always mounted (empty at first) so
          screen readers announce message changes; a region mounting
          together with its text is often missed. Visible card below
          duplicates it, hence no live attrs on the card. */}
      <span className="sr-only" role="status" aria-live="polite">{message}</span>
      {/* Spoken message, also shown big for family/helpers */}
      {message && (
        <FrostedCard padding="lg" className="rounded-card">
          <div className="flex items-start gap-3">
            <Volume2 className="mt-1 h-7 w-7 shrink-0 text-sw-olive" aria-hidden />
            <p className="text-xl leading-relaxed">{message}</p>
          </div>
        </FrostedCard>
      )}
      {heard && phase !== 'idle' && (
        <p className="text-center text-base text-sw-muted">
          {t('voice.readback.heard', { text: heard })}
        </p>
      )}

      {/* Big confirmation card */}
      {(phase === 'confirm' || phase === 'offer') && (
        <section className="space-y-5 p-card p-6 text-center sm:p-8">
          {phase === 'offer' && offer ? (
            <>
              <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <Store className="h-8 w-8" aria-hidden />
              </span>
              <div className="text-2xl font-semibold text-sw-forest">{offer.pharmacy.name}</div>
              <div className="text-4xl font-semibold text-sw-forest"><Currency amount={offer.price} /></div>
              <p className="text-base leading-relaxed text-sw-muted">{t('voice.hero.rxNote')}</p>
            </>
          ) : (
            <>
              <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
                <IntentIcon className="h-8 w-8" aria-hidden />
              </span>
              <div className="text-3xl font-semibold text-sw-forest">
                {parsed?.item || ''}{parsed && parsed.quantity > 1 ? ` × ${parsed.quantity}` : ''}
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button className="min-h-16 text-xl" onClick={() => void confirmCurrent()}>
              <Check className="h-7 w-7" aria-hidden /> {t('voice.hero.yes')}
            </Button>
            <Button variant="outline" className="min-h-16 text-xl" onClick={cancelCurrent}>
              <X className="h-7 w-7" aria-hidden /> {t('voice.hero.no')}
            </Button>
          </div>
        </section>
      )}

      {/* Symptom: consult route, no diagnosis, no medicine suggestion */}
      {phase === 'symptom' && (
        <section className="space-y-4 p-card p-6 text-center sm:p-8">
          <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-sw-mint text-sw-forest">
            <Stethoscope className="h-8 w-8" aria-hidden />
          </span>
          <div className="text-2xl font-semibold text-sw-forest">{t('voice.hero.symptomTitle')}</div>
          <p className="text-lg leading-relaxed text-sw-muted">{t('voice.hero.symptomBody')}</p>
          <div className="grid gap-3">
            <Button
              className="min-h-16 text-xl"
              onClick={() => {
                setParsed({ intent: 'medicine', item: GENERIC_CONSULT_REQUEST, quantity: 1, quantityExplicit: false, confidence: 1, needsClarification: false, symptomOnly: true })
                void postMedicineRequest(GENERIC_CONSULT_REQUEST, 1, 'Patient requested pharmacist consultation via voice.')
              }}
            >
              <Pill className="h-7 w-7" aria-hidden /> {t('voice.hero.symptomPharmacist')}
            </Button>
            <Button variant="outline" className="min-h-16 text-xl" onClick={() => setView('doctors')}>
              <Stethoscope className="h-7 w-7" aria-hidden /> {t('voice.hero.symptomDoctor')}
            </Button>
            <Button variant="ghost" className="min-h-14 text-lg" onClick={cancelCurrent}>
              {t('voice.hero.no')}
            </Button>
          </div>
        </section>
      )}

      {/* Emergency: 112 first, nothing else. No medicine, no queue. */}
      {phase === 'emergency' && (
        <section className="space-y-4 rounded-card border-2 border-destructive/50 bg-sw-card p-6 text-center sm:p-8">
          <Phone className="mx-auto h-12 w-12 text-destructive" aria-hidden />
          <p className="text-xl font-semibold leading-relaxed">{emergencyLine(lang)}</p>
          <a
            href="tel:112"
            className="flex min-h-16 items-center justify-center gap-2 rounded-full bg-destructive px-4 text-2xl font-bold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/40"
          >
            <Phone className="h-7 w-7" aria-hidden /> 112
          </a>
          <Button variant="ghost" className="min-h-14 text-lg" onClick={cancelCurrent}>
            {t('voice.hero.no')}
          </Button>
        </section>
      )}

      {phase === 'done' && requestId && (
        <ArrowButton className="min-h-16 w-full justify-center text-xl" onClick={() => setView('request-detail', { id: requestId })}>
          {t('voice.hero.viewRequest')}
        </ArrowButton>
      )}

      {/* Optional typed fallback — never required */}
      <form
        className="flex items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card p-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed.trim()) {
            handleTranscript(typed.trim(), 'request')
            setTyped('')
          }
        }}
      >
        <Input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={t('voice.hero.typedPlaceholder')}
          className="min-h-12 min-w-0 flex-1 border-0 bg-transparent px-4 text-lg shadow-none focus-visible:ring-0"
          aria-label={t('voice.hero.typedPlaceholder')}
        />
        <Button type="submit" variant="secondary" className="min-h-14 shrink-0 px-4 text-lg sm:px-6">
          {t('voice.hero.typedButton')}
        </Button>
      </form>
    </div>
  )
}
