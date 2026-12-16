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
  const [error, setError] = React.useState('')

  async function sendOtp(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const res = await api.post('/assisted-requests', {
        patientPhone: phone.trim(),
        medicineName: medicine.trim(),
        quantity: Math.max(1, parseInt(quantity) || 1),
        pincode: pincode.trim() || undefined,
      })
      setRequestId(res.data.requestId)
      setPatientName(res.data.patientName || '')
      setStep(2)
    } catch (err: any) {
      setError(err?.message || t('pro3.pharm.assistedOtpSendError'))
    } finally { setBusy(false) }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await api.post(`/assisted-requests/${requestId}/verify`, { otp: otp.trim() })
      setStep(3)
    } catch (err: any) {
      setError(err?.message || t('pro3.pharm.assistedOtpWrong'))
    } finally { setBusy(false) }
  }

  function reset() {
    setStep(1); setPhone(''); setMedicine(''); setQuantity('1'); setPincode(''); setOtp(''); setRequestId(''); setError('')
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 text-sw-ink sm:p-6">
      <BackHomeBar backView="ph-customers" homeView="ph-dashboard" title={t('pro3.pharm.assistedOrder')} />
      <section className="rounded-[22px] bg-sw-mint p-5 sm:p-6">
        <Eyebrow className="text-[13px] font-extrabold text-sw-forest">{t('pro3.pharm.assistedEyebrow')}</Eyebrow>
        <h1 className="mt-2 text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">
          {t('pro3.pharm.assistedTitle')} <span className="underline decoration-sw-lime decoration-4 underline-offset-4">{t('pro3.pharm.assistedAccent')}</span>
        </h1>
        <p className="mt-3 flex items-start gap-2 text-lg leading-relaxed text-sw-muted">
          <Users className="mt-1 h-6 w-6 shrink-0 text-sw-forest" aria-hidden />
          <span>{t('pro3.pharm.assistedHint')}</span>
        </p>
      </section>
      <div className="flex items-center gap-3" aria-label={t('pharmv2.stepOf', { n: step })}>
        {[1, 2, 3].map((n) => (
          <span key={n} aria-hidden className={`h-2 flex-1 rounded-full ${step >= n ? 'bg-sw-forest' : 'bg-sw-hairline'}`} />
        ))}
        <span className="text-base font-semibold tabular-nums text-sw-forest">{t('pharmv2.stepOf', { n: step })}</span>
      </div>
      <SpokenError message={error} />

      {step === 1 && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none"><CardContent className="p-5 sm:p-6">
          <form className="space-y-4" onSubmit={sendOtp}>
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
            <ArrowButton type="submit" className="min-h-14 w-full text-base font-extrabold" disabled={busy || !phone.trim() || !medicine.trim()}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" aria-hidden /> : <KeyRound className="h-7 w-7" aria-hidden />}
              {t('pro3.pharm.sendOtpToPatient')}
            </ArrowButton>
          </form>
        </CardContent></Card>
      )}

      {step === 2 && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none"><CardContent className="p-5 sm:p-6">
          <form className="space-y-4" onSubmit={verify}>
            <p className="text-lg leading-relaxed text-sw-forest">
              {t('pro3.pharm.otpSentTo', { name: patientName || t('pro3.pharm.patient') })}
            </p>
            <div className="space-y-2">
              <Label htmlFor="ao-otp" className="flex items-center gap-2 text-lg font-bold text-sw-forest"><KeyRound className="h-6 w-6 text-sw-olive" aria-hidden /> {t('pro3.pharm.otpLabel')}</Label>
              <Input id="ao-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="min-h-16 rounded-full bg-sw-card text-center text-3xl tracking-[0.4em]" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} required />
            </div>
            <ArrowButton type="submit" className="min-h-14 w-full text-base font-extrabold" disabled={busy || otp.length !== 6}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" aria-hidden /> : <CheckCircle2 className="h-7 w-7" aria-hidden />}
              {t('pro3.pharm.confirmConsent')}
            </ArrowButton>
            <Button type="button" variant="outline" className="min-h-14 w-full text-base font-bold" onClick={reset}>
              {t('pro3.pharm.startAgain')}
            </Button>
          </form>
        </CardContent></Card>
      )}

      {step === 3 && (
        <Card className="rounded-[22px] border-sw-hairline bg-sw-card shadow-none"><CardContent className="space-y-4 p-5 text-center sm:p-6">
          <span className="mx-auto flex size-20 items-center justify-center rounded-full bg-sw-lime"><CheckCircle2 className="h-10 w-10 text-sw-forest" aria-hidden /></span>
          <p className="text-[28px] font-bold leading-[1.2] tracking-[-0.02em] text-sw-forest">{t('pro3.pharm.doneTitle')}</p>
          <p className="text-lg leading-relaxed text-sw-muted">{t('pro3.pharm.doneBody', { medicine })}</p>
          <ArrowButton className="min-h-14 w-full text-base font-extrabold" onClick={reset}>
            <Users className="h-7 w-7" aria-hidden /> {t('pro3.pharm.helpAnother')}
          </ArrowButton>
        </CardContent></Card>
      )}
    </div>
  )
}
