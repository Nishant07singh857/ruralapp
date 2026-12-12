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

export function AssistedOrderView() {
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
      setError(err?.message || 'OTP nahi bheja ja saka. Number check karke phir koshish karein.')
    } finally { setBusy(false) }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await api.post(`/assisted-requests/${requestId}/verify`, { otp: otp.trim() })
      setStep(3)
    } catch (err: any) {
      setError(err?.message || 'OTP sahi nahi hai. Patient ke phone par aaya OTP phir se bharein.')
    } finally { setBusy(false) }
  }

  function reset() {
    setStep(1); setPhone(''); setMedicine(''); setQuantity('1'); setPincode(''); setOtp(''); setRequestId(''); setError('')
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <BackHomeBar backView="ph-customers" homeView="ph-dashboard" title="Patient ki madad se order" />
      <p className="flex items-start gap-2 text-lg">
        <Users className="mt-1 h-7 w-7 shrink-0" />
        Jo patient khud app nahi chala sakte, unke liye aap order karein.
        OTP <b>patient ke phone</b> par jayega — wahi unki ijazat hai.
      </p>
      <SpokenError message={error} />

      {step === 1 && (
        <Card><CardContent className="p-4">
          <form className="space-y-4" onSubmit={sendOtp}>
            <div className="space-y-2">
              <Label htmlFor="ao-phone" className="flex items-center gap-2 text-lg"><Phone className="h-6 w-6" /> Patient ka mobile number</Label>
              <Input id="ao-phone" inputMode="tel" autoComplete="tel" className="min-h-14 text-xl" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ao-med" className="flex items-center gap-2 text-lg"><Pill className="h-6 w-6" /> Dawai ka naam</Label>
              <Input id="ao-med" className="min-h-14 text-xl" value={medicine} onChange={(e) => setMedicine(e.target.value)} placeholder="Paracetamol 500" required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ao-qty" className="text-lg">Kitni chahiye</Label>
                <Input id="ao-qty" inputMode="numeric" className="min-h-14 text-xl" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ao-pin" className="text-lg">PIN code (gaon ka)</Label>
                <Input id="ao-pin" inputMode="numeric" className="min-h-14 text-xl" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="226001" />
              </div>
            </div>
            <Button type="submit" className="min-h-16 w-full text-xl" disabled={busy || !phone.trim() || !medicine.trim()}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : <KeyRound className="h-7 w-7" />}
              Patient ko OTP bhejein
            </Button>
          </form>
        </CardContent></Card>
      )}

      {step === 2 && (
        <Card><CardContent className="p-4">
          <form className="space-y-4" onSubmit={verify}>
            <p className="text-xl">
              📱 {patientName ? <b>{patientName}</b> : 'Patient'} ke phone par OTP gaya hai.
              Unse OTP poochh kar yahan bharein. OTP 5 minute mein khatm ho jayega.
            </p>
            <div className="space-y-2">
              <Label htmlFor="ao-otp" className="flex items-center gap-2 text-lg"><KeyRound className="h-6 w-6" /> 6-digit OTP</Label>
              <Input id="ao-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="min-h-16 text-center text-3xl tracking-[0.4em]" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} required />
            </div>
            <Button type="submit" className="min-h-16 w-full text-xl" disabled={busy || otp.length !== 6}>
              {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : <CheckCircle2 className="h-7 w-7" />}
              Ijazat pakki karein, request bhejein
            </Button>
            <Button type="button" variant="outline" className="min-h-14 w-full text-lg" onClick={reset}>
              Dobara shuru karein
            </Button>
          </form>
        </CardContent></Card>
      )}

      {step === 3 && (
        <Card><CardContent className="space-y-4 p-4 text-center">
          <CheckCircle2 className="mx-auto h-16 w-16 text-primary" />
          <p className="text-2xl font-bold">Ho gaya!</p>
          <p className="text-lg">
            Patient ki ijazat mil gayi. “{medicine}” ki request paas ki pharmacies ko bhej di gayi hai.
            Jawab aate hi patient ko khabar milegi.
          </p>
          <Button className="min-h-16 w-full text-xl" onClick={reset}>
            <Users className="h-7 w-7" /> Ek aur patient ki madad karein
          </Button>
        </CardContent></Card>
      )}
    </div>
  )
}
