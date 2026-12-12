'use client'

// Consult room UI (patient + doctor): one screen, big icon-first actions,
// back/home always visible, simple spoken errors (zero-learning checklist).
// Flow for patient: 1) "Doctor se baat ki ijazat dein" (consent, one tap)
// 2) "Video par baat karein" or chat below. Doctor additionally gets
// prescription issuance + complete. Video opens the provider room minted
// server-side; when video is not configured the API says so honestly and
// chat remains the path — no dead button.

import * as React from 'react'
import { Video, Send, ShieldCheck, FilePlus2, CheckCircle2, Loader2, MessageCircle } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { BackHomeBar, SpokenError } from './zero-learning'
import { toast } from 'sonner'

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

export function ConsultRoomView() {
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
    if (!appointmentId) { setError('Appointment nahi mila. Peeche jaakar phir kholein.'); return }
    try {
      const res = await api.get(`/appointments/${appointmentId}/consult`)
      setRoom(res.data as Room)
      setError('')
    } catch (e: any) {
      setError(e?.message || 'Consult khul nahi paya. Internet check karke phir koshish karein.')
    }
  }, [appointmentId])

  React.useEffect(() => { void load() }, [load])
  // Light polling for chat while the room is open (realtime also notifies).
  React.useEffect(() => {
    const t = setInterval(() => { void load() }, 15000)
    return () => clearInterval(t)
  }, [load])

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action); setError('')
    try {
      const res = await api.post(`/appointments/${appointmentId}/consult`, { action, ...extra })
      if (action === 'join' && res.data?.videoUrl) {
        window.open(res.data.videoUrl, '_blank', 'noopener')
        toast.success('Video khul gaya hai / Video opened')
      }
      if (action === 'issue-prescription') { toast.success('Parcha bhej diya / Prescription sent'); setRxText('') }
      if (action === 'complete') toast.success('Consult pura ho gaya / Consultation complete')
      await load()
      return true
    } catch (e: any) {
      setError(e?.message || 'Kuch gadbad ho gayi. Phir koshish karein.')
      return false
    } finally { setBusy('') }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <BackHomeBar
        backView={isDoctor ? 'doc-appointments' : 'appointments'}
        homeView={isDoctor ? 'doc-dashboard' : 'home'}
        title={isDoctor ? 'Patient se baat / Consult' : 'Doctor se baat / Consult'}
      />
      <SpokenError message={error} />
      {!room ? (
        <div className="space-y-3" aria-label="Loading">
          <Skeleton className="h-24 w-full" /><Skeleton className="h-40 w-full" /><Skeleton className="h-14 w-full" />
        </div>
      ) : (
        <>
          <Card><CardContent className="space-y-1 p-4 text-lg">
            <p className="text-xl font-bold">
              {room.role === 'PATIENT' ? `Dr. ${room.appointment.doctorName}` : room.appointment.patientName}
            </p>
            <p>{new Date(room.appointment.scheduledAt).toLocaleString('hi-IN')} • {room.appointment.code}</p>
            <p>
              {room.phase === 'WAITING' && '⏳ Consult abhi shuru nahi hua. Samay se 10 minute pehle video khulega. Tab tak yahan likh kar baat kar sakte hain.'}
              {room.phase === 'OPEN' && '🟢 Consult ka samay hai. Video par baat karein ya neeche likhein.'}
              {room.phase === 'ENDED' && '✅ Consult pura ho gaya. 24 ghante tak yahan sawal poochh sakte hain.'}
              {room.phase === 'CANCELLED' && '❌ Ye appointment radd (cancel) ho gayi hai.'}
            </p>
            {room.appointment.prescriptionId && <p>📋 Parcha (prescription) mil gaya hai — Prescriptions mein dekhein.</p>}
          </CardContent></Card>

          {room.role === 'PATIENT' && !room.consentGranted && room.phase !== 'CANCELLED' && (
            <Button className="min-h-16 w-full text-xl" disabled={busy === 'consent'} onClick={() => act('consent')}>
              {busy === 'consent' ? <Loader2 className="h-7 w-7 animate-spin" /> : <ShieldCheck className="h-7 w-7" />}
              Doctor se baat ki ijazat dein
            </Button>
          )}

          {room.canJoinVideo && (
            <Button className="min-h-16 w-full text-xl" disabled={busy === 'join'} onClick={() => act('join')}>
              {busy === 'join' ? <Loader2 className="h-7 w-7 animate-spin" /> : <Video className="h-7 w-7" />}
              Video par baat karein
            </Button>
          )}
          {room.phase === 'OPEN' && !room.video.configured && (
            <p className="text-lg">📹 Video abhi uplabdh nahi hai — neeche likh kar doctor se baat karein.</p>
          )}

          <Card><CardContent className="space-y-3 p-4">
            <p className="flex items-center gap-2 text-xl font-bold"><MessageCircle className="h-7 w-7" /> Likh kar baat karein</p>
            <div className="max-h-80 space-y-2 overflow-y-auto" aria-live="polite">
              {room.messages.length === 0 && <p className="text-lg text-muted-foreground">Abhi koi message nahi hai.</p>}
              {room.messages.map((m) => (
                <div key={m.id} className={m.mine ? 'text-right' : 'text-left'}>
                  <span className={`inline-block max-w-[85%] rounded-2xl px-4 py-2 text-lg ${m.mine ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                    {m.text}
                  </span>
                </div>
              ))}
            </div>
            {room.canChat ? (
              <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (draft.trim() && await act('message', { text: draft.trim() })) setDraft('') }}>
                <Input className="min-h-14 text-lg" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Yahan likhein…" aria-label="Message likhein" />
                <Button type="submit" className="min-h-14 px-5 text-lg" disabled={busy === 'message' || !draft.trim()}>
                  <Send className="h-6 w-6" /> Bhejein
                </Button>
              </form>
            ) : (
              <p className="text-lg text-muted-foreground">Is appointment ki chat band ho gayi hai.</p>
            )}
          </CardContent></Card>

          {room.role === 'DOCTOR' && room.canIssuePrescription && (
            <Card><CardContent className="space-y-3 p-4">
              <p className="flex items-center gap-2 text-xl font-bold"><FilePlus2 className="h-7 w-7" /> Parcha bhejein (Prescription)</p>
              <p className="text-base text-muted-foreground">Ek line mein ek dawai: naam, taakat, kitni baar. Udaaharan: Paracetamol 500mg, din mein 2 baar, 5 din</p>
              <Textarea className="min-h-28 text-lg" value={rxText} onChange={(e) => setRxText(e.target.value)} aria-label="Dawaiyon ki list" />
              <Button
                className="min-h-14 w-full text-lg"
                disabled={busy === 'issue-prescription' || !rxText.trim()}
                onClick={() => act('issue-prescription', {
                  items: rxText.split('\n').map((l) => l.trim()).filter(Boolean).map((medicineName) => ({ medicineName })),
                })}
              >
                <FilePlus2 className="h-6 w-6" /> Parcha patient ko bhejein
              </Button>
              {room.appointment.status === 'IN_PROGRESS' && (
                <Button variant="outline" className="min-h-14 w-full text-lg" disabled={busy === 'complete'} onClick={() => act('complete')}>
                  <CheckCircle2 className="h-6 w-6" /> Consult pura karein
                </Button>
              )}
            </CardContent></Card>
          )}
        </>
      )}
    </div>
  )
}
