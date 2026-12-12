'use client'

import * as React from 'react'
import { useAppStore, type ViewKey } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Mic, MicOff, Loader2, ArrowRight, ArrowLeft, Sparkles, MessageSquareText,
  Stethoscope, Package, FileText, Search, Volume2, AlertTriangle, Check, RotateCcw,
} from 'lucide-react'
import { EmptyState } from '@/components/app/common/states'
import { toast } from 'sonner'

interface VoiceEntities {
  medicineName?: string | null
  orderCode?: string | null
  doctorName?: string | null
  specialty?: string | null
  query?: string | null
}
type Intent = 'find_medicine' | 'track_order' | 'book_appointment' | 'upload_prescription' | 'other'

interface VoiceResult {
  transcription: string
  intent: Intent
  entities: VoiceEntities
  suggestedAction: { view: string; params?: Record<string, string> } | null
  response: string
}

const INTENT_ICON: Record<Intent, React.ComponentType<{ className?: string }>> = {
  find_medicine: Search,
  track_order: Package,
  book_appointment: Stethoscope,
  upload_prescription: FileText,
  other: MessageSquareText,
}
const INTENT_COLOR: Record<Intent, string> = {
  find_medicine: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  track_order: 'bg-amber-50 text-amber-700 border-amber-200',
  book_appointment: 'bg-teal-50 text-teal-700 border-teal-200',
  upload_prescription: 'bg-rose-50 text-rose-700 border-rose-200',
  other: 'bg-zinc-50 text-zinc-700 border-zinc-200',
}

function pickMime(): string | null {
  if (typeof window === 'undefined') return null
  const cands = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/wav']
  for (const c of cands) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c)) return c
  }
  return ''
}

export function VoiceOrderView() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const lang = useAppStore((s) => s.lang)

  const [recording, setRecording] = React.useState(false)
  const [processing, setProcessing] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<VoiceResult | null>(null)
  const [seconds, setSeconds] = React.useState(0)
  const [confirmed, setConfirmed] = React.useState(false)

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null)
  const chunksRef = React.useRef<BlobPart[]>([])
  const streamRef = React.useRef<MediaStream | null>(null)
  const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null)

  const cleanupStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop())
      streamRef.current = null
    }
  }

  React.useEffect(() => {
    return () => {
      cleanupStream()
      if (timerRef.current) clearInterval(timerRef.current)
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop() } catch {}
      }
    }
  }, [])

  const startRecording = async () => {
    setError(null)
    setResult(null)
    setSeconds(0)
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError(t('ai.voice.micUnsupported'))
      toast.error(t('ai.voice.micUnsupported'))
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mime = pickMime()
      const options: MediaRecorderOptions = mime ? { mimeType: mime } : {}
      const mr = new MediaRecorder(stream, options)
      chunksRef.current = []
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      mr.onerror = () => {
        setError(t('ai.voice.recordingFailed'))
        toast.error(t('ai.voice.recordingFailed'))
        setRecording(false)
        cleanupStream()
      }
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mime || 'audio/webm' })
        if (blob.size === 0) {
          setError(t('ai.voice.recordingFailed'))
          toast.error(t('ai.voice.recordingFailed'))
          setRecording(false)
          cleanupStream()
          return
        }
        sendAudio(blob)
        cleanupStream()
      }
      mr.start()
      mediaRecorderRef.current = mr
      setRecording(true)
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000)
    } catch (e: any) {
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') {
        setError(t('ai.voice.micDenied'))
        toast.error(t('ai.voice.micDenied'))
      } else {
        setError(e?.message || t('ai.voice.recordingFailed'))
        toast.error(e?.message || t('ai.voice.recordingFailed'))
      }
      cleanupStream()
    }
  }

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop() } catch {}
    }
    setRecording(false)
  }

  const toggleRecording = () => {
    if (recording) stopRecording()
    else startRecording()
  }

  const sendAudio = async (blob: Blob) => {
    setProcessing(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('audio', blob, 'voice.webm')
      const res = await fetch('/api/v1/ai/voice-order', {
        method: 'POST',
        body: form,
        credentials: 'same-origin',
      })
      const text = await res.text()
      let json: any
      try { json = JSON.parse(text) } catch { throw new Error(t('voice.failed')) }
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || t('voice.failed'))
      }
      const data = json.data as VoiceResult
      setConfirmed(false)
      setResult(data)
      if (!data.transcription) {
        toast.message(t('voice.heardNothing'))
      } else {
        toast.success(t('voice.transcribed'))
      }
    } catch (e: any) {
      setError(e?.message || t('voice.failed'))
      toast.error(e?.message || t('voice.failed'))
    } finally {
      setProcessing(false)
    }
  }

  // Hindi readback: speak back what was heard + what will happen, and only
  // act after the patient confirms. Locale follows the chosen language,
  // defaulting to Hindi (hi-IN) for the patient surface.
  const readbackText = result
    ? [
        result.transcription ? t('voice.readback.heard', { text: result.transcription }) : '',
        result.response || '',
        result.suggestedAction ? t('voice.confirm.prompt') : '',
      ]
        .filter(Boolean)
        .join(' ')
    : ''

  const speakReadback = React.useCallback(() => {
    if (!readbackText || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const locale =
      lang === 'mr' ? 'mr-IN' : lang === 'bn' ? 'bn-IN' : lang === 'ta' ? 'ta-IN' : lang === 'en' ? 'en-IN' : 'hi-IN'
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(readbackText)
    utterance.lang = locale
    utterance.rate = 0.95
    const voice = window.speechSynthesis
      .getVoices()
      .find((v) => v.lang?.toLowerCase().startsWith(locale.toLowerCase()))
    if (voice) utterance.voice = voice
    window.speechSynthesis.speak(utterance)
  }, [readbackText, lang])

  // Speak the readback once when a result arrives (best-effort: some browsers
  // require a user gesture, hence the explicit Listen button below too).
  const spokenForRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (!result || !readbackText) return
    const key = `${result.transcription}|${result.response}`
    if (spokenForRef.current === key) return
    spokenForRef.current = key
    speakReadback()
  }, [result, readbackText, speakReadback])

  React.useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel()
      }
    }
  }, [])

  const takeAction = () => {
    if (!result?.suggestedAction) return
    const { view, params } = result.suggestedAction
    // Only allow a safe allowlist of views
    const allowed: ViewKey[] = ['find-medicine', 'orders', 'doctors', 'prescriptions', 'home']
    if (!allowed.includes(view as ViewKey)) {
      setView('home')
      return
    }
    setView(view as ViewKey, params || {})
  }

  const examples = [
    { text: t('ai.voice.example1'), icon: Search },
    { text: t('ai.voice.example2'), icon: Package },
    { text: t('ai.voice.example3'), icon: Stethoscope },
    { text: t('ai.voice.example4'), icon: FileText },
  ]

  return (
    <div className="space-y-4 pb-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => setView('home')} aria-label={t('common.back')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-xl md:text-2xl font-semibold flex items-center gap-2">
            <Mic className="h-5 w-5 text-primary" />
            {t('ai.voice.title')}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">{t('ai.voice.subtitle')}</p>
        </div>
      </div>

      {/* Mic card */}
      <Card>
        <CardContent className="p-6 flex flex-col items-center gap-4 text-center">
          <button
            type="button"
            onClick={toggleRecording}
            disabled={processing}
            aria-label={recording ? t('ai.voice.recording') : t('ai.voice.tapToSpeak')}
            className={`h-24 w-24 rounded-full flex items-center justify-center transition shadow-sm border-2 ${
              recording
                ? 'bg-rose-600 text-white border-rose-700 animate-pulse'
                : 'bg-primary text-primary-foreground border-primary hover:bg-primary/90'
            } disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {processing ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : recording ? (
              <MicOff className="h-9 w-9" />
            ) : (
              <Mic className="h-9 w-9" />
            )}
          </button>

          <div className="text-sm font-medium">
            {processing ? t('ai.voice.processing') :
             recording ? t('ai.voice.recording') :
             t('ai.voice.tapToSpeak')}
          </div>

          {recording && (
            <div className="text-xs text-muted-foreground tabular-nums">
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
            </div>
          )}

          {/* Example phrases */}
          {!recording && !result && (
            <div className="w-full mt-2 space-y-2 text-left">
              <div className="text-xs font-medium text-muted-foreground">{t('ai.voice.exampleTitle')}</div>
              <div className="grid sm:grid-cols-2 gap-2">
                {examples.map((ex, i) => {
                  const Icon = ex.icon
                  return (
                    <div key={i} className="rounded-md border border-border/60 bg-muted/30 p-2.5 flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span className="text-xs text-foreground/80">{ex.text}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t('common.error')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Result */}
      {result && (
        <div className="space-y-3">
          {result.transcription && (
            <Card>
              <CardContent className="p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Volume2 className="h-3.5 w-3.5" />
                  {t('ai.voice.transcription')}
                </div>
                <div className="text-sm font-medium">&ldquo;{result.transcription}&rdquo;</div>
              </CardContent>
            </Card>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  {t('ai.voice.intent')}
                </div>
                {(() => {
                  const Icon = INTENT_ICON[result.intent]
                  return (
                    <div className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm font-medium ${INTENT_COLOR[result.intent]}`}>
                      <Icon className="h-4 w-4" />
                      {t(`ai.voice.intent.${result.intent}`)}
                    </div>
                  )
                })()}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                  {t('ai.voice.entities')}
                </div>
                {Object.entries(result.entities || {}).filter(([, v]) => v).length === 0 ? (
                  <p className="text-xs text-muted-foreground">—</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(result.entities || {}).map(([k, v]) =>
                      v ? (
                        <Badge key={k} variant="outline" className="text-[11px]">
                          <span className="text-muted-foreground">{k}:</span>&nbsp;{String(v)}
                        </Badge>
                      ) : null
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                {t('ai.voice.response')}
              </div>
              <div className="text-sm">{result.response}</div>
            </CardContent>
          </Card>

          {/* Readback + confirm before acting */}
          <Card className="border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950">
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Volume2 className="h-4 w-4 text-primary" aria-hidden />
                {t('voice.readback.title')}
              </div>
              <p className="text-sm" aria-live="polite">{readbackText}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-12 px-4" onClick={speakReadback}>
                  <Volume2 className="mr-1.5 h-4 w-4" aria-hidden />
                  {t('voice.readback.listen')}
                </Button>
                {result.suggestedAction && !confirmed && (
                  <>
                    <Button
                      className="min-h-12 px-4"
                      onClick={() => {
                        setConfirmed(true)
                        takeAction()
                      }}
                    >
                      <Check className="mr-1.5 h-4 w-4" aria-hidden />
                      {t('voice.confirm.yes')}
                      <ArrowRight className="ml-1 h-4 w-4" aria-hidden />
                    </Button>
                    <Button
                      variant="outline"
                      className="min-h-12 px-4"
                      onClick={() => {
                        setResult(null)
                        setConfirmed(false)
                        spokenForRef.current = null
                        startRecording()
                      }}
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" aria-hidden />
                      {t('voice.confirm.no')}
                    </Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {!recording && !result && !error && !processing && (
        <EmptyState
          icon={Mic}
          title={t('ai.voice.title')}
          message={t('ai.voice.empty')}
        />
      )}
    </div>
  )
}
