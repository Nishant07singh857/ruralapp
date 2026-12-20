'use client'

import * as React from 'react'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { request as rawRequest } from '@/lib/api-client'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  ArrowLeft, ArrowRight, HeartPulse, Loader2, User, Store, ShieldCheck,
  CheckCircle2, AlertTriangle, Mail, Phone, MapPin, FileText, Clock,
} from 'lucide-react'
import { toast } from 'sonner'
import { Eyebrow } from '@/components/design/eyebrow'
import { ArrowButton } from '@/components/design/arrow-button'
import { ProgressRing, Timeline, rise } from './pharmacy/ui'
import { friendlyError } from '@/lib/friendly-error'

interface SubmitResult {
  ok: boolean
  message: string
  pharmacy: { id: string; name: string; verificationStatus: string }
}

export function PharmacyRegisterScreen() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)

  const [step, setStep] = React.useState<1 | 2 | 3>(1)
  const [submitting, setSubmitting] = React.useState(false)
  const [done, setDone] = React.useState<SubmitResult | null>(null)

  // Step 1: Owner details
  const [ownerName, setOwnerName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [phone, setPhone] = React.useState('')
  const [password, setPassword] = React.useState('')

  // Step 2: Pharmacy details
  const [name, setName] = React.useState('')
  const [address, setAddress] = React.useState('')
  const [pincode, setPincode] = React.useState('')
  const [city, setCity] = React.useState('')
  const [stateVal, setStateVal] = React.useState('')

  // Step 3: License details
  const [drugLicenseNumber, setDrugLicenseNumber] = React.useState('')
  const [operatingHours, setOperatingHours] = React.useState('Mon–Sat · 9:00 AM – 9:00 PM')
  const [bankAccount, setBankAccount] = React.useState('')

  const stepLabels: Array<{ n: 1 | 2 | 3; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { n: 1, label: t('phreg.steps.owner'), icon: User },
    { n: 2, label: t('phreg.steps.pharmacy'), icon: Store },
    { n: 3, label: t('phreg.steps.license'), icon: ShieldCheck },
  ]

  const validateStep1 = (): string | null => {
    if (!ownerName.trim()) return t('phreg.err.ownerName')
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return t('phreg.err.email')
    if (!/^[6-9]\d{9}$/.test(phone.trim())) return t('phreg.err.phone')
    if (password.length < 6) return t('phreg.err.password')
    return null
  }
  const validateStep2 = (): string | null => {
    if (!name.trim()) return t('phreg.err.name')
    if (!address.trim()) return t('phreg.err.address')
    if (!/^\d{6}$/.test(pincode.trim())) return t('phreg.err.pincode')
    if (!city.trim()) return t('phreg.err.city')
    if (!stateVal.trim()) return t('phreg.err.state')
    return null
  }
  const validateStep3 = (): string | null => {
    if (!drugLicenseNumber.trim()) return t('phreg.err.license')
    return null
  }

  const next = () => {
    if (step === 1) {
      const err = validateStep1()
      if (err) return toast.error(err)
      setStep(2)
    } else if (step === 2) {
      const err = validateStep2()
      if (err) return toast.error(err)
      setStep(3)
    }
  }
  const back = () => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))

  const submit = async () => {
    const err = validateStep3()
    if (err) return toast.error(err)
    setSubmitting(true)
    try {
      // Use raw fetch (not api.post) because we don't want to send a session header on this public route
      const res = await rawRequest<SubmitResult>('/pharmacy/register', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          ownerName: ownerName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          password,
          address: address.trim(),
          pincode: pincode.trim(),
          city: city.trim(),
          state: stateVal.trim(),
          drugLicenseNumber: drugLicenseNumber.trim(),
          operatingHours: operatingHours.trim() || undefined,
          bankAccount: bankAccount.trim() || undefined,
        }),
      })
      setDone(res)
      toast.success(t('phreg.successToast'))
    } catch (e: any) {
      toast.error(friendlyError(e, t('phreg.err.submit')))
    } finally {
      setSubmitting(false)
    }
  }

  const goLogin = () => {
    setView('home')
  }

  return (
    <div className="app-sticky-footer-wrapper min-h-dvh bg-sw-cream text-sw-ink">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-sw-hairline bg-sw-cream/95">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <button onClick={goLogin} className="flex min-h-12 items-center gap-2 rounded-full pe-3 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50" aria-label={t('common.back')}>
            <div className="flex size-12 items-center justify-center rounded-full bg-sw-forest text-sw-lime">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div className="text-start">
              <div className="text-lg font-semibold tracking-tight text-sw-forest">{t('app.name')}</div>
              <div className="text-sm text-sw-muted">{t('app.tagline')}</div>
            </div>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:py-10">
        {done ? (
          <Card className="rounded-sheet border-sw-lime bg-sw-mint shadow-none">
            <CardContent className="p-6 text-center space-y-3">
              <div className="mx-auto flex size-20 items-center justify-center rounded-full bg-sw-lime text-sw-forest">
                <CheckCircle2 className="h-10 w-10" aria-hidden />
              </div>
              <h2 className="text-3xl font-medium tracking-tight text-sw-forest">{t('phreg.successTitle')}</h2>
              <p className="mx-auto max-w-xl text-lg leading-relaxed text-sw-muted">{t('phreg.successBody')}</p>
              <div className="flex max-w-full flex-wrap items-center justify-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-4 py-2 text-base text-sw-forest">
                <Badge variant="outline" className="rounded-full border-transparent bg-sw-lime px-3 py-1 text-sm font-semibold text-sw-forest">{t('phreg.statusPending')}</Badge>
                <span className="min-w-0 break-words font-medium">{done.pharmacy.name}</span>
              </div>
              <div className="rounded-card border border-sw-lime bg-sw-card p-4 text-start">
                <Timeline
                  steps={[
                    { label: t('phreg.steps.owner'), state: 'done' },
                    { label: t('phreg.steps.pharmacy'), state: 'done' },
                    { label: t('phreg.steps.license'), state: 'current' },
                  ]}
                />
                <p className="mt-3 flex items-start gap-3 text-base text-sw-forest">
                  <Clock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden />
                  <span>{t('phreg.timeline')}</span>
                </p>
              </div>
              <ArrowButton onClick={goLogin} className="mt-2 max-w-full whitespace-normal text-center leading-snug">
                {t('phreg.backToLogin')}
              </ArrowButton>
            </CardContent>
          </Card>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(300px,400px)_minmax(0,1fr)]">
            <aside className="space-y-5 lg:sticky lg:top-24">
            <section className="rounded-sheet bg-sw-forest p-5 text-sw-cream sm:p-8">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
              <Eyebrow tone="lime">{t('pro3.pharm.registerEyebrow')}</Eyebrow>
              <h1 className="mt-2 break-words text-4xl font-medium leading-[1.12] tracking-tight sm:text-5xl">
                {t('phreg.title')} <span className="underline decoration-sw-lime decoration-4 underline-offset-4">{t('pro3.pharm.registerAccent')}</span>
              </h1>
              <p className="mt-3 max-w-2xl text-lg leading-relaxed text-sw-cream/80">{t('phreg.subtitle')}</p>
                </div>
                <ProgressRing value={Math.round((step / 3) * 100)} size={76} label={`${step}/3`} tone="lime" />
              </div>
              {(name.trim() || city.trim() || ownerName.trim()) && (
                <dl className="mt-5 space-y-2 border-t border-sw-cream/15 pt-4 text-base">
                  {ownerName.trim() && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-sw-cream/70">{t('phreg.steps.owner')}</dt>
                      <dd className="min-w-0 break-words text-end font-bold">{ownerName.trim()}</dd>
                    </div>
                  )}
                  {name.trim() && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-sw-cream/70">{t('phreg.steps.pharmacy')}</dt>
                      <dd className="min-w-0 break-words text-end font-bold">{name.trim()}{city.trim() ? ` · ${city.trim()}` : ''}</dd>
                    </div>
                  )}
                  {drugLicenseNumber.trim() && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-sw-cream/70">{t('phreg.steps.license')}</dt>
                      <dd className="min-w-0 break-all text-end font-bold tabular-nums">{drugLicenseNumber.trim()}</dd>
                    </div>
                  )}
                </dl>
              )}
            </section>

            {/* Stepper */}
            <div className="flex items-center gap-2 sm:gap-3">
              {stepLabels.map((s, i) => {
                const active = step >= s.n
                const Icon = s.icon
                return (
                  <React.Fragment key={s.n}>
                    <button
                      type="button"
                      onClick={() => { if (s.n < step) setStep(s.n) }}
                      disabled={s.n > step}
                      aria-current={step === s.n ? 'step' : undefined}
                      className={`flex min-h-12 items-center gap-2 rounded-full px-3 py-1.5 text-base transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 ${active ? 'bg-sw-mint text-sw-forest' : 'text-sw-muted'} ${s.n < step ? 'cursor-pointer hover:bg-sw-sage' : 'cursor-default'} ${step === s.n ? 'font-semibold' : ''}`}
                    >
                      <span className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${active ? 'bg-sw-forest text-sw-lime' : 'bg-sw-sage text-sw-muted'}`}>
                        {step > s.n ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                      </span>
                      <span className="hidden sm:inline">{s.label}</span>
                    </button>
                    {i < stepLabels.length - 1 && (
                      <div className={`h-1 flex-1 rounded-full ${step > s.n ? 'bg-sw-olive' : 'bg-sw-hairline'}`} />
                    )}
                  </React.Fragment>
                )
              })}
            </div>
            </aside>

            <div className="min-w-0 space-y-4">
            <Card {...rise(step)} key={step} className="motion-safe:animate-slide-up-fade rounded-sheet border-sw-hairline bg-sw-card shadow-none">
              <CardHeader className="pb-2">
                <CardTitle className="text-xl font-medium tracking-tight text-sw-forest flex items-center gap-2">
                  {step === 1 && (<><User className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('phreg.s1.title')}</>)}
                  {step === 2 && (<><Store className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('phreg.s2.title')}</>)}
                  {step === 3 && (<><ShieldCheck className="h-5 w-5 shrink-0 text-sw-olive" aria-hidden /> {t('phreg.s3.title')}</>)}
                </CardTitle>
                <CardDescription>
                  {step === 1 && t('phreg.s1.desc')}
                  {step === 2 && t('phreg.s2.desc')}
                  {step === 3 && t('phreg.s3.desc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
              <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (step < 3) next(); else if (!submitting) submit() }}>
                {step === 1 && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="owner" className="text-base font-semibold text-sw-forest">{t('phreg.f.ownerName')} <span className="text-destructive">*</span></Label>
                      <Input id="owner" autoComplete="name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder={t('phreg.ph.ownerName')} aria-required="true" enterKeyHint="next" />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="email" className="flex items-center gap-1.5 text-base font-semibold text-sw-forest"><Mail className="h-4 w-4" /> {t('phreg.f.email')} <span className="text-destructive">*</span></Label>
                        <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@pharmacy.in" autoComplete="email" aria-required="true" enterKeyHint="next" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="phone" className="flex items-center gap-1.5 text-base font-semibold text-sw-forest"><Phone className="h-4 w-4" /> {t('phreg.f.phone')} <span className="text-destructive">*</span></Label>
                        <Input id="phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98XXXXXXXX" autoComplete="tel" maxLength={10} aria-required="true" enterKeyHint="next" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pwd" className="text-base font-semibold text-sw-forest">{t('phreg.f.password')} <span className="text-destructive">*</span></Label>
                      <Input id="pwd" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" aria-required="true" aria-describedby="pwd-hint" enterKeyHint="next" />
                      <p id="pwd-hint" className="text-sm text-sw-muted">{t('phreg.hint.password')}</p>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pname" className="text-base font-semibold text-sw-forest">{t('phreg.f.name')} <span className="text-destructive">*</span></Label>
                      <Input id="pname" autoComplete="organization" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('phreg.ph.name')} aria-required="true" enterKeyHint="next" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="addr" className="flex items-center gap-1.5 text-base font-semibold text-sw-forest"><MapPin className="h-4 w-4" /> {t('phreg.f.address')} <span className="text-destructive">*</span></Label>
                      <Input id="addr" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t('phreg.ph.address')} aria-required="true" enterKeyHint="next" />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="pin" className="text-base font-semibold text-sw-forest">{t('phreg.f.pincode')} <span className="text-destructive">*</span></Label>
                        <Input id="pin" autoComplete="postal-code" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="411001" maxLength={6} inputMode="numeric" aria-required="true" enterKeyHint="next" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="city" className="text-base font-semibold text-sw-forest">{t('phreg.f.city')} <span className="text-destructive">*</span></Label>
                        <Input id="city" autoComplete="address-level2" value={city} onChange={(e) => setCity(e.target.value)} placeholder={t('phreg.ph.city')} aria-required="true" enterKeyHint="next" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="st" className="text-base font-semibold text-sw-forest">{t('phreg.f.state')} <span className="text-destructive">*</span></Label>
                        <Input id="st" autoComplete="address-level1" value={stateVal} onChange={(e) => setStateVal(e.target.value)} placeholder={t('phreg.ph.state')} aria-required="true" enterKeyHint="next" />
                      </div>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 rounded-card border border-sw-lime bg-sw-mint px-4 py-3 text-base text-sw-forest">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{t('phreg.licenseNotice')}</span>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lic" className="flex items-center gap-1.5 text-base font-semibold text-sw-forest"><FileText className="h-4 w-4" /> {t('phreg.f.license')} <span className="text-destructive">*</span></Label>
                      <Input id="lic" value={drugLicenseNumber} onChange={(e) => setDrugLicenseNumber(e.target.value)} placeholder="MH-XX-123456" aria-required="true" aria-describedby="lic-hint" autoCapitalize="characters" autoComplete="off" enterKeyHint="next" />
                      <p id="lic-hint" className="text-sm text-sw-muted">{t('phreg.hint.license')}</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hrs" className="flex items-center gap-1.5 text-base font-semibold text-sw-forest"><Clock className="h-4 w-4" /> {t('phreg.f.hours')}</Label>
                      <Input id="hrs" value={operatingHours} onChange={(e) => setOperatingHours(e.target.value)} placeholder={t('phreg.ph.hours')} />
                    </div>
                    <div className="rounded-card bg-sw-sage px-4 py-3 text-base text-sw-forest">
                      <p className="font-bold">{t('pharmv6.register.review')}</p>
                      <p className="mt-1 break-words leading-relaxed">
                        {name.trim()} · {city.trim()}{pincode.trim() ? ` — ${pincode.trim()}` : ''} · {ownerName.trim()}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bank" className="text-base font-semibold text-sw-forest">{t('phreg.f.bank')}</Label>
                      <Input id="bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} placeholder={t('phreg.ph.bank')} aria-describedby="bank-hint" autoComplete="off" enterKeyHint="done" />
                      <p id="bank-hint" className="text-sm text-sw-muted">{t('phreg.hint.bank')}</p>
                    </div>
                  </div>
                )}

                <div className="sticky bottom-3 z-10 flex flex-col-reverse gap-2 rounded-sheet border border-sw-hairline bg-sw-card p-3 shadow-float sm:flex-row sm:items-center sm:justify-between">
                  {step > 1 ? (
                    <Button type="button" variant="outline" onClick={back} disabled={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('common.back')}
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" onClick={goLogin} disabled={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden /> {t('phreg.backToLogin')}
                    </Button>
                  )}
                  {step < 3 ? (
                    <ArrowButton type="submit" aria-busy={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      {t('common.continue')} <ArrowRight className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
                    </ArrowButton>
                  ) : (
                    <ArrowButton type="submit" disabled={submitting} aria-busy={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CheckCircle2 className="h-5 w-5" aria-hidden />}
                      {t('phreg.submit')}
                    </ArrowButton>
                  )}
                </div>
              </form>
              </CardContent>
            </Card>

            <p className="text-sm text-sw-muted text-center">
              {t('phreg.footerNote')}
            </p>
            </div>
          </div>
        )}
      </main>

      <footer className="mt-auto border-t border-sw-hairline py-5 text-center text-sm text-sw-muted">
        {t('footer.made')} · <span className="font-medium">Swasth Network</span> · {new Date().getFullYear()}
      </footer>
    </div>
  )
}
