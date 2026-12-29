'use client'

// Assisted ordering UI (ASHA / pharmacy staff on behalf of a patient who
// cannot operate the app). Two big steps, nothing else on screen:
//   Step 1: patient ka mobile number + dawai ka naam -> "OTP bhejein"
//           (OTP goes to the PATIENT's phone — that is their consent)
//   Step 2: patient se OTP poochh kar bharein -> request pharmacies ko jati hai
// Back/home always visible; errors in simple spoken Hindi-first words.

import * as React from 'react'
import { Phone, Pill, KeyRound, CheckCircle2, Loader2, Users } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/api-client'
import { BackHomeBar, SpokenError } from '@/components/app/common/zero-learning'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { Timeline, rise } from './ui'
import { friendlyError } from '@/lib/friendly-error'
import { clearDraft, loadDraft, saveDraft, useInFlightGuard } from './pharmacy-utils'

const DRAFT_KEY = 'assisted-order'
interface AssistedDraft { phone: string; medicine: string; quantity: string; pincode: string }

export function AssistedOrderView() {
  const t = useT()
  const [step, setStep] = React.useState<1 | 2 | 3>(1)
  const [phone, setPhone] = React.useState('')
  const [medicine, setMedicine] = React.useState('')
  const [quantity, setQuantity] = React.useState('1')
  const [pincode, setPincode] = React.useState('')
  const [otp, setOtp] = React.useState('')
  const [requestId, setRequestId] = React.useState('')
  const [patientName, setPatientName] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [resending, setResending] = React.useState(false)
  const [error, setError] = React.useState('')
  const [draftRestored, setDraftRestored] = React.useState(false)
  const guard = useInFlightGuard()

  // Draft autosave (sessionStorage: patient phone is PHI, tab-scoped,
  // wiped on logout). OTP/requestId are NEVER saved. Refresh mid-form
  // no longer wipes what was typed.
  React.useEffect(() => {
    const draft = loadDraft<AssistedDraft>('session', DRAFT_KEY, 24 * 60 * 60 * 1000)
    if (draft && (draft.phone || draft.medicine)) {
      setPhone(draft.phone || ''); setMedicine(draft.medicine || '')
      setQuantity(draft.quantity || '1'); setPincode(draft.pincode || '')
      setDraftRestored(true)
    }
  }, [])
  React.useEffect(() => {
    if (step !== 1) return
    if (!phone && !medicine && !pincode) { clearDraft('session', DRAFT_KEY); return }
    saveDraft<AssistedDraft>('session', DRAFT_KEY, { phone, medicine, quantity, pincode })
  }, [step, phone, medicine, quantity, pincode])

  function validateDetails(): string | null {
    const digits = phone.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
    if (!/^[6-9]\d{9}$/.test(digits)) return t('fix3.phoneInvalid')
    if (pincode.trim() && !/^\d{6}$/.test(pincode.trim())) return t('fix3.pincodeInvalid')
    if (!/^\d+$/.test(quantity.trim()) || parseInt(quantity, 10) < 1 || parseInt(quantity, 10) > 1000) return t('fix3.qtyInvalid')
    return null
  }

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault()
    if (!guard.acquire('assisted')) return
    const invalid = validateDetails()
    if (invalid) { guard.release('assisted'); setError(invalid); return }
    setBusy(true); setError('')
    try {
      const res = await api.post<{ requestId: string; patientName?: string }>('/assisted-requests', {
        patientPhone: phone.trim(),
        medicineName: medicine.trim(),
        quantity: parseInt(quantity, 10),
        pincode: pincode.trim() || undefined,
      })
      setRequestId(res.requestId)
      setPatientName(res.patientName || '')
      setStep(2)
    } catch (err: any) {
      setError(friendlyError(err, t('pro3.pharm.assistedOtpSendError')))
    } finally { setBusy(false); guard.release('assisted') }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    if (!guard.acquire('assisted')) return
    setBusy(true); setError('')
    try {
      await api.post(`/assisted-requests/${requestId}/verify`, { otp: otp.trim() })
      clearDraft('session', DRAFT_KEY); setDraftRestored(false)
      setStep(3)
    } catch (err: any) {
      setError(friendlyError(err, t('pro3.pharm.assistedOtpWrong')))
    } finally { setBusy(false); guard.release('assisted') }
  }

  function reset() {
    clearDraft('session', DRAFT_KEY); setDraftRestored(false)
    setStep(1); setPhone(''); setMedicine(''); setQuantity('1'); setPincode(''); setOtp(''); setRequestId(''); setError('')
  }

  return (
    <div className="ph-sec mx-auto min-w-0 max-w-2xl space-y-6 p-3 pb-28 text-sw-ink min-[600px]:pb-6">
      {/* No title here: the hero below carries it (bar title squeezed to 4 lines). */}
      <BackHomeBar backView="ph-customers" homeView="ph-dashboard" />
      <section className="ph-rowcard rounded-[20px] bg-sw-mint p-5 sm:p-6">
        <Eyebrow className="text-sm font-bold text-sw-forest">{t('pro3.pharm.assistedEyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[1.75rem] font-semibold leading-[1.2] tracking-[-0.015em] text-sw-forest">
          {t('pro3.pharm.assistedTitle')} <span className="underline decoration-sw-lime decoration-4 underline-offset-4">{t('pro3.pharm.assistedAccent')}</span>
        </h1>
        <p className="ph-desc mt-2 flex items-start gap-2">
          <Users className="mt-1 h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
          <span>{t('pro3.pharm.assistedHint')}</span>
        </p>
      </section>
      <div aria-label={t('pharmv2.stepOf', { n: step })}>
        <Timeline
          steps={[
            { label: t('pharmv6.assisted.stepDetails'), state: step > 1 ? 'done' : 'current' },
            { label: t('pharmv6.assisted.stepConsent'), state: step > 2 ? 'done' : step === 2 ? 'current' : 'upcoming' },
            { label: t('pharmv6.assisted.stepDone'), state: step === 3 ? 'current' : 'upcoming' },
          ]}
        />
        <p className="mt-2 text-base font-semibold tabular-nums text-sw-forest">{t('pharmv2.stepOf', { n: step })}</p>
        <div role="img" aria-label={t('pharmv2.stepOf', { n: step })} className="ph-thinbar mt-2 overflow-hidden rounded-full bg-sw-mint">
          <div className="h-full rounded-full bg-sw-forest transition-[width] duration-250 ease-out motion-reduce:transition-none" style={{ width: `${(step / 3) * 100}%` }} />
        </div>
      </div>
      <SpokenError message={error} />

      {step === 1 && (
        <Card {...rise(0)} className="motion-safe:animate-slide-up-fade rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]"><CardContent className="p-5 sm:p-6">
          <form className="space-y-4" onSubmit={sendOtp}>
            {draftRestored && (
              <p role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-full bg-sw-sage px-4 py-2 text-sm font-semibold text-sw-forest dark:bg-white/10 dark:text-sw-cream">
                <span>{t('pharmv8.draftRestored')}</span>
                <button type="button" onClick={reset} className="ph-hit-link shrink-0 font-bold underline underline-offset-2 outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/60 rounded-full">
                  {t('pharmv8.clearDraft')}
                </button>
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="ao-phone" className="flex items-center gap-2 text-lg font-bold text-sw-forest"><Phone className="h-6 w-6 text-sw-olive" aria-hidden /> {t('pro3.pharm.patientMobile')}</Label>
              <Input id="ao-phone" inputMode="tel" autoComplete="tel" className="min-h-14 rounded-full bg-sw-card px-5 text-lg" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ao-med" className="flex items-center gap-2 text-lg font-bold text-sw-forest"><Pill className="h-6 w-6 text-sw-olive" aria-hidden /> {t('pro3.pharm.medicineName')}</Label>
              <Input id="ao-med" className="min-h-14 rounded-full bg-sw-card px-5 text-lg" value={medicine} onChange={(e) => setMedicine(e.target.value)} placeholder="Paracetamol 500" required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ao-qty" className="text-lg font-bold text-sw-forest">{t('pro3.pharm.howMany')}</Label>
                <Input id="ao-qty" inputMode="numeric" className="min-h-14 rounded-full bg-sw-card px-5 text-lg" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ao-pin" className="text-lg font-bold text-sw-forest">{t('pro3.pharm.villagePin')}</Label>
                <Input id="ao-pin" inputMode="numeric" className="min-h-14 rounded-full bg-sw-card px-5 text-lg" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="226001" />
              </div>
            </div>
            <ArrowButton type="submit" className="min-h-14 w-full text-base font-bold" disabled={busy || !phone.trim() || !medicine.trim()}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" aria-hidden /> : <KeyRound className="h-7 w-7" aria-hidden />}
              {t('pro3.pharm.sendOtpToPatient')}
            </ArrowButton>
          </form>
        </CardContent></Card>
      )}

      {step === 2 && (
        <Card {...rise(0)} className="motion-safe:animate-slide-up-fade rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]"><CardContent className="p-5 sm:p-6">
          <form className="space-y-4" onSubmit={verify}>
            <p className="text-base leading-relaxed text-sw-forest">
              {t('pro3.pharm.otpSentTo', { name: patientName || t('pro3.pharm.patient') })}
            </p>
            <p className="flex flex-wrap items-center gap-2 text-base">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-mint px-3.5 py-1.5 font-bold text-sw-forest">
                <Pill className="h-4 w-4" aria-hidden /> {medicine} × {quantity || 1}
              </span>
              {phone.trim().length >= 4 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sw-sage px-3.5 py-1.5 font-bold tabular-nums text-sw-forest">
                  <Phone className="h-4 w-4" aria-hidden /> ••••{phone.trim().slice(-4)}
                </span>
              )}
            </p>
            <div className="space-y-2">
              <Label htmlFor="ao-otp-0" className="flex items-center gap-2 text-lg font-bold text-sw-forest"><KeyRound className="h-6 w-6 text-sw-olive" aria-hidden /> {t('pro3.pharm.otpLabel')}</Label>
              <Otp6 value={otp} onChange={setOtp} label={t('pro3.pharm.otpLabel')} />
              <p aria-live="polite" className="text-base font-semibold tabular-nums text-sw-muted">
                {otp.length === 6 ? t('pharmv6.assisted.otpReady') : t('pharmv6.assisted.otpProgress', { n: otp.length })}
              </p>
            </div>
            <ArrowButton type="submit" className="min-h-14 w-full text-base font-bold" disabled={busy || otp.length !== 6}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" aria-hidden /> : <CheckCircle2 className="h-7 w-7" aria-hidden />}
              {t('pro3.pharm.confirmConsent')}
            </ArrowButton>
            <Button
              type="button" variant="outline" className="rounded-full min-h-14 w-full text-base font-bold" disabled={busy}
              onClick={async () => {
                if (!guard.acquire('assisted')) return
                setBusy(true); setResending(true); setError('')
                try {
                  const res = await api.post<{ requestId: string; patientName?: string }>('/assisted-requests', {
                    patientPhone: phone.trim(), medicineName: medicine.trim(),
                    quantity: parseInt(quantity, 10) || 1, pincode: pincode.trim() || undefined,
                  })
                  setRequestId(res.requestId)
                  setOtp('')
                } catch (err: any) {
                  setError(friendlyError(err, t('pro3.pharm.assistedOtpSendError')))
                } finally { setBusy(false); setResending(false); guard.release('assisted') }
              }}
              aria-busy={resending || undefined}
            >
              {resending ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
              {resending ? t('otp.sending') : t('fix3.resendOtp')}
            </Button>
            <Button type="button" variant="outline" className="rounded-full min-h-14 w-full text-base font-bold" disabled={busy} onClick={reset}>
              {t('pro3.pharm.startAgain')}
            </Button>
          </form>
        </CardContent></Card>
      )}

      {step === 3 && (
        <Card className="rounded-[20px] border-sw-hairline bg-sw-card shadow-[0_16px_40px_-24px_rgba(11,59,54,0.28)]"><CardContent className="space-y-4 p-5 text-center sm:p-6">
          <span className="mx-auto flex size-20 items-center justify-center rounded-full bg-sw-lime"><CheckCircle2 className="h-10 w-10 text-sw-forest" aria-hidden /></span>
          <p className="text-[1.75rem] font-semibold leading-[1.2] tracking-[-0.02em] text-sw-forest">{t('pro3.pharm.doneTitle')}</p>
          <p className="ph-desc">{t('pro3.pharm.doneBody', { medicine })}</p>
          <ArrowButton className="min-h-14 w-full text-base font-bold" onClick={reset}>
            <Users className="h-7 w-7" aria-hidden /> {t('pro3.pharm.helpAnother')}
          </ArrowButton>
        </CardContent></Card>
      )}
    </div>
  )
}

/** Six segmented OTP boxes — paste fills all, backspace walks back. */
function Otp6({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const refs = React.useRef<(HTMLInputElement | null)[]>([])
  const digits = value.padEnd(6, ' ').slice(0, 6).split('')
  const setDigit = (i: number, raw: string) => {
    const cleaned = raw.replace(/[^0-9]/g, '')
    if (!cleaned) {
      onChange((value.slice(0, i) + value.slice(i + 1)).slice(0, 6))
      return
    }
    onChange((value.slice(0, i) + cleaned + value.slice(i + cleaned.length)).slice(0, 6))
    refs.current[Math.min(i + cleaned.length, 5)]?.focus()
  }
  return (
    <div className="flex gap-1.5 min-[400px]:gap-2" role="group" aria-label={label}>
      {digits.map((d, i) => (
        <input
          key={i}
          id={i === 0 ? 'ao-otp-0' : undefined}
          ref={(el) => { refs.current[i] = el }}
          value={d.trim()}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i].trim() && i > 0) {
              e.preventDefault()
              onChange((value.slice(0, i - 1) + value.slice(i)).slice(0, 6))
              refs.current[i - 1]?.focus()
            }
          }}
          onPaste={(e) => { e.preventDefault(); setDigit(0, e.clipboardData.getData('text')) }}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={i === 0 ? 6 : 1}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          enterKeyHint="done"
          aria-label={`${label} ${i + 1}/6`}
          className={`ph-otp h-16 min-w-0 flex-1 rounded-2xl min-[400px]:max-w-12 ${i === 3 ? 'ms-2 min-[400px]:ms-3' : ''} border-[1.5px] text-center text-2xl font-bold tabular-nums text-sw-forest caret-sw-forest outline-none transition-[border-color,background-color,box-shadow,transform] duration-150 ease-out focus:border-sw-forest focus:shadow-[0_0_0_3px_var(--sw-mint)] motion-safe:focus:scale-105 ${
            d.trim() ? 'border-sw-olive bg-sw-sage' : 'border-input bg-sw-card'
          }`}
        />
      ))}
    </div>
  )
}
