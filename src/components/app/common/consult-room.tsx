'use client'

// Consult room UI (patient + doctor): one screen, big icon-first actions,
// back/home always visible, simple spoken errors (zero-learning checklist).
// Flow for patient: 1) "Doctor se baat ki ijazat dein" (consent, one tap)
// 2) "Video par baat karein" or chat below. Doctor additionally gets
// prescription issuance + complete. Video opens the provider room minted
// server-side; when video is not configured the API says so honestly and
// chat remains the path — no dead button.

import * as React from 'react'
import {
  Video, Send, ShieldCheck, FilePlus2, CheckCircle2, Loader2, MessageCircle,
  Clock, XCircle, ClipboardList, VideoOff,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from './use-t'
import { BackHomeBar, SpokenError } from './zero-learning'
import { ArrowButton } from '@/components/design/arrow-button'
import { Sticker } from '@/components/design/sticker'
import { LoadingState as DesignLoadingState } from '@/components/design/states'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'

interface RoomMessage { id: string; senderRole: string; text: string; createdAt: string; mine: boolean }
interface Room {
  appointment: { id: string; code: string; status: string; type: string; scheduledAt: string; doctorName: string; specialty: string; patientName: string; prescriptionId: string | null }
  role: 'PATIENT' | 'DOCTOR'
  phase: string
  canJoinVideo: boolean
  canChat: boolean
  canIssuePrescription: boolean
  consentGranted: boolean
  video: { configured: boolean; provider: string | null; reason?: string }
  messages: RoomMessage[]
}

const PHASE_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  WAITING: Clock,
  OPEN: Video,
  ENDED: CheckCircle2,
  CANCELLED: XCircle,
}

export function ConsultRoomView() {
  const t = useT()
  // Callbacks below keep their original dependency arrays; the ref
  // gives them the current translator without re-arming the poll.
  const tRef = React.useRef(t)
  tRef.current = t
  const viewParams = useAppStore((s) => s.viewParams)
  const session = useAppStore((s) => s.session)
  const appointmentId = viewParams.id
  const isDoctor = session?.role === 'DOCTOR'
  const [room, setRoom] = React.useState<Room | null>(null)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [draft, setDraft] = React.useState('')
  const [rxText, setRxText] = React.useState('')

  const load = React.useCallback(async () => {
    if (!appointmentId) { setError(tRef.current('pat2.consult.notFound')); return }
    try {
      const res = await api.get(`/appointments/${appointmentId}/consult`)
      setRoom(res.data as Room)
      setError('')
    } catch (e: any) {
      setError(friendlyError(e, tRef.current('pat2.consult.loadError')))
    }
  }, [appointmentId])

  React.useEffect(() => { void load() }, [load])
  // Light polling for chat while the room is open (realtime also notifies).
  React.useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void load() }, 15000)
    return () => clearInterval(t)
  }, [load])

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action); setError('')
    try {
      const res = await api.post(`/appointments/${appointmentId}/consult`, { action, ...extra })
      if (action === 'join' && res.data?.videoUrl) {
        window.open(res.data.videoUrl, '_blank', 'noopener')
        toast.success(tRef.current('pat2.consult.videoOpened'))
      }
      if (action === 'issue-prescription') { toast.success(tRef.current('pat2.consult.rxSent')); setRxText('') }
      if (action === 'complete') toast.success(tRef.current('pat2.consult.completedToast'))
      await load()
      return true
    } catch (e: any) {
      setError(friendlyError(e, tRef.current('pat2.consult.actionError')))
      return false
    } finally { setBusy('') }
  }

  const PhaseIcon = room ? PHASE_ICON[room.phase] : undefined

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-4">
      <BackHomeBar
        backView={isDoctor ? 'doc-appointments' : 'appointments'}
        homeView={isDoctor ? 'doc-dashboard' : 'home'}
        title={isDoctor ? t('pat2.consult.titleDoctor') : t('pat2.consult.titlePatient')}
      />
      <SpokenError message={error} />
      {!room ? (
        <DesignLoadingState label={t('pat2.consult.loading')} rows={3} />
      ) : (
        <>
          {/* Video stage */}
          <section className="relative overflow-hidden rounded-sheet bg-[linear-gradient(160deg,var(--sw-forest)_0%,var(--sw-forest-deep)_75%)] p-6 text-sw-cream sm:p-8">
            <span aria-hidden className="absolute -end-16 -top-24 size-64 rounded-full bg-sw-lime/25" />
            <span aria-hidden className="absolute end-8 top-10 hidden size-72 rounded-full border border-white/30 sm:block" />
            <div className="relative">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-2xl font-medium tracking-tight sm:text-3xl">
                    {room.role === 'PATIENT' ? `Dr. ${room.appointment.doctorName}` : room.appointment.patientName}
                  </h2>
                  {room.role === 'PATIENT' && room.appointment.specialty && (
                    <p className="mt-1 text-base text-sw-cream/80">{room.appointment.specialty}</p>
                  )}
                  <p className="mt-1.5 text-base text-sw-cream/80">
                    {new Date(room.appointment.scheduledAt).toLocaleString()} · {room.appointment.code}
                  </p>
                </div>
                <Sticker tone="lime">
                  {PhaseIcon && <PhaseIcon aria-hidden />}
                  {t(`pat2.consult.phaseLabel.${room.phase}`)}
                </Sticker>
              </div>

              <div className="mt-8 flex flex-col items-center text-center">
                <span
                  aria-hidden
                  className="flex size-20 items-center justify-center rounded-full border border-white/40 bg-white/10"
                >
                  <Video className="size-10" />
                </span>
                <p className="mt-5 max-w-prose text-lg leading-relaxed">
                  {room.phase === 'WAITING' && t('pat2.consult.phaseWaiting')}
                  {room.phase === 'OPEN' && t('pat2.consult.phaseOpen')}
                  {room.phase === 'ENDED' && t('pat2.consult.phaseEnded')}
                  {room.phase === 'CANCELLED' && t('pat2.consult.phaseCancelled')}
                </p>
              </div>

              {room.appointment.prescriptionId && (
                <p className="mt-6 flex items-start gap-2.5 rounded-card bg-white/10 p-4 text-base leading-relaxed">
                  <ClipboardList className="mt-0.5 size-6 shrink-0 text-sw-lime" aria-hidden />
                  {t('pat2.consult.rxReceived')}
                </p>
              )}
            </div>
          </section>

          {room.role === 'PATIENT' && !room.consentGranted && room.phase !== 'CANCELLED' && (
            <ArrowButton
              variant="lime"
              className="min-h-16 w-full justify-center text-lg"
              disabled={busy === 'consent'}
              onClick={() => act('consent')}
            >
              <span className="inline-flex items-center gap-2.5">
                {busy === 'consent' ? (
                  <Loader2 className="size-7 animate-spin" aria-hidden />
                ) : (
                  <ShieldCheck className="size-7" aria-hidden />
                )}
                {t('pat2.consult.consent')}
              </span>
            </ArrowButton>
          )}

          {room.canJoinVideo && (
            <ArrowButton
              variant="lime"
              className="min-h-16 w-full justify-center text-lg"
              disabled={busy === 'join'}
              onClick={() => act('join')}
            >
              <span className="inline-flex items-center gap-2.5">
                {busy === 'join' ? (
                  <Loader2 className="size-7 animate-spin" aria-hidden />
                ) : (
                  <Video className="size-7" aria-hidden />
                )}
                {t('pat2.consult.joinVideo')}
              </span>
            </ArrowButton>
          )}
          {room.phase === 'OPEN' && !room.video.configured && (
            <p className="flex items-start gap-2.5 rounded-card bg-sw-sage p-4 text-base leading-relaxed text-sw-forest">
              <VideoOff className="mt-0.5 size-6 shrink-0 text-sw-olive" aria-hidden />
              {t('pat2.consult.videoUnavailable')}
            </p>
          )}

          {/* Chat panel */}
          <section className="space-y-4 rounded-sheet border border-sw-hairline bg-sw-card p-5 sm:p-6">
            <h2 className="flex items-center gap-2.5 text-xl font-semibold text-sw-forest">
              <MessageCircle className="size-7 text-sw-olive" aria-hidden />
              {t('pat2.consult.chatTitle')}
            </h2>
            <div className="max-h-80 space-y-2.5 overflow-y-auto pe-1" aria-live="polite">
              {room.messages.length === 0 && (
                <p className="py-6 text-center text-base text-sw-muted">
                  {t('pat2.consult.noMessages')}
                </p>
              )}
              {room.messages.map((m) => (
                <div key={m.id} className={m.mine ? 'text-end' : 'text-start'}>
                  <span
                    className={`inline-block max-w-[85%] px-4 py-3 text-start text-base leading-relaxed ${
                      m.mine
                        ? 'rounded-card rounded-ee-md bg-sw-forest text-sw-cream'
                        : 'rounded-card rounded-es-md bg-sw-sage text-sw-ink'
                    }`}
                  >
                    {m.text}
                  </span>
                </div>
              ))}
            </div>
            {room.canChat ? (
              <form
                className="flex gap-2 border-t border-sw-hairline pt-4"
                onSubmit={async (e) => { e.preventDefault(); if (draft.trim() && await act('message', { text: draft.trim() })) setDraft('') }}
              >
                <Input
                  className="min-h-14 flex-1 text-base"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t('pat2.consult.chatPlaceholder')}
                  aria-label={t('pat2.consult.chatLabel')}
                />
                <Button
                  type="submit"
                  className="min-h-14 shrink-0 px-6 text-base"
                  disabled={busy === 'message' || !draft.trim()}
                >
                  <Send className="size-5 rtl:-scale-x-100" aria-hidden />
                  {t('pat2.consult.send')}
                </Button>
              </form>
            ) : (
              <p className="border-t border-sw-hairline pt-4 text-base text-sw-muted">
                {t('pat2.consult.chatClosed')}
              </p>
            )}
          </section>

          {room.role === 'DOCTOR' && room.canIssuePrescription && (
            <section className="space-y-4 rounded-sheet border border-sw-hairline bg-sw-card p-5 sm:p-6">
              <h2 className="flex items-center gap-2.5 text-xl font-semibold text-sw-forest">
                <FilePlus2 className="size-7 text-sw-olive" aria-hidden />
                {t('pat2.consult.rxTitle')}
              </h2>
              <p className="text-base leading-relaxed text-sw-muted">
                {t('pat2.consult.rxHint')}
              </p>
              <Textarea
                className="min-h-28 rounded-card border-sw-hairline bg-sw-card px-5 text-base"
                value={rxText}
                onChange={(e) => setRxText(e.target.value)}
                aria-label={t('pat2.consult.rxLabel')}
              />
              <ArrowButton
                className="w-full justify-center text-lg"
                disabled={busy === 'issue-prescription' || !rxText.trim()}
                onClick={() => act('issue-prescription', {
                  items: rxText.split('\n').map((l) => l.trim()).filter(Boolean).map((medicineName) => ({ medicineName })),
                })}
              >
                <span className="inline-flex items-center gap-2.5">
                  <FilePlus2 className="size-6" aria-hidden />
                  {t('pat2.consult.rxSend')}
                </span>
              </ArrowButton>
              {room.appointment.status === 'IN_PROGRESS' && (
                <Button
                  variant="outline"
                  className="min-h-14 w-full text-base"
                  disabled={busy === 'complete'}
                  onClick={() => act('complete')}
                >
                  <CheckCircle2 className="size-6" aria-hidden />
                  {t('pat2.consult.complete')}
                </Button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
