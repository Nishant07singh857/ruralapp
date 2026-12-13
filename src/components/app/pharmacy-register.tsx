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
  ArrowLeft, ArrowRight, HeartPulse, Globe, Loader2, User, Store, ShieldCheck,
  CheckCircle2, AlertTriangle, Mail, Phone, MapPin, FileText, Clock,
} from 'lucide-react'
import { toast } from 'sonner'

interface SubmitResult {
  ok: boolean
  message: string
  pharmacy: { id: string; name: string; verificationStatus: string }
}

export function PharmacyRegisterScreen() {
  const t = useT()
  const setView = useAppStore((s) => s.setView)
  const setLang = useAppStore((s) => s.setLang)
  const lang = useAppStore((s) => s.lang)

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
      toast.error(e?.message || t('phreg.err.submit'))
    } finally {
      setSubmitting(false)
    }
  }

  const goLogin = () => {
    setView('home')
  }

  return (
    <div className="min-h-dvh app-sticky-footer-wrapper bg-background">
      {/* Header */}
      <header className="border-b border-border/60 bg-background sticky top-0 z-10">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <button onClick={goLogin} className="flex items-center gap-2.5 hover:opacity-80 transition" aria-label={t('common.back')}>
            <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div className="text-left">
              <div className="font-semibold tracking-tight">{t('app.name')}</div>
              <div className="text-xs text-muted-foreground">{t('app.tagline')}</div>
            </div>
          </button>
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
            <Globe className="h-4 w-4 mr-1.5" />
            {lang === 'en' ? 'हिंदी' : 'English'}
          </Button>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-3xl px-4 py-4 space-y-4 sm:py-8 md:py-12">
        {done ? (
          <Card className="border-border bg-secondary">
            <CardContent className="p-6 text-center space-y-3">
              <div className="mx-auto h-12 w-12 rounded-full bg-secondary text-success flex items-center justify-center">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h2 className="text-xl font-semibold text-success">{t('phreg.successTitle')}</h2>
              <p className="text-sm text-success">{t('phreg.successBody')}</p>
              <div className="rounded-md border border-border bg-white px-3 py-2 text-xs text-success flex max-w-full flex-wrap items-center justify-center gap-2">
                <Badge variant="outline" className="bg-secondary text-warning border-border">{t('phreg.statusPending')}</Badge>
                <span className="min-w-0 break-words font-medium">{done.pharmacy.name}</span>
              </div>
              <div className="rounded-md bg-secondary border border-border p-3 text-xs text-warning text-left flex items-start gap-2">
                <Clock className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{t('phreg.timeline')}</span>
              </div>
              <Button onClick={goLogin} className="mt-2 max-w-full whitespace-normal text-center leading-snug">
                {t('phreg.backToLogin')}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2">
                <Store className="h-6 w-6 text-primary" />
                {t('phreg.title')}
              </h1>
              <p className="text-sm text-muted-foreground">{t('phreg.subtitle')}</p>
            </div>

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
                      className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs sm:text-sm transition ${active ? 'text-primary' : 'text-muted-foreground'} ${s.n < step ? 'cursor-pointer hover:bg-accent' : 'cursor-default'} ${step === s.n ? 'font-semibold' : ''}`}
                    >
                      <span className={`h-6 w-6 rounded-full flex items-center justify-center text-[13px] font-bold ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                        {step > s.n ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
                      </span>
                      <span className="hidden sm:inline">{s.label}</span>
                    </button>
                    {i < stepLabels.length - 1 && (
                      <div className={`flex-1 h-0.5 rounded-full ${step > s.n ? 'bg-primary' : 'bg-border'}`} />
                    )}
                  </React.Fragment>
                )
              })}
            </div>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  {step === 1 && (<><User className="h-4 w-4 text-primary" /> {t('phreg.s1.title')}</>)}
                  {step === 2 && (<><Store className="h-4 w-4 text-primary" /> {t('phreg.s2.title')}</>)}
                  {step === 3 && (<><ShieldCheck className="h-4 w-4 text-primary" /> {t('phreg.s3.title')}</>)}
                </CardTitle>
                <CardDescription>
                  {step === 1 && t('phreg.s1.desc')}
                  {step === 2 && t('phreg.s2.desc')}
                  {step === 3 && t('phreg.s3.desc')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {step === 1 && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="owner">{t('phreg.f.ownerName')} <span className="text-destructive">*</span></Label>
                      <Input id="owner" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder={t('phreg.ph.ownerName')} />
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="email" className="flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> {t('phreg.f.email')} <span className="text-destructive">*</span></Label>
                        <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@pharmacy.in" autoComplete="email" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="phone" className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" /> {t('phreg.f.phone')} <span className="text-destructive">*</span></Label>
                        <Input id="phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98XXXXXXXX" autoComplete="tel" maxLength={10} />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pwd">{t('phreg.f.password')} <span className="text-destructive">*</span></Label>
                      <Input id="pwd" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                      <p className="text-[13px] text-muted-foreground">{t('phreg.hint.password')}</p>
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="pname">{t('phreg.f.name')} <span className="text-destructive">*</span></Label>
                      <Input id="pname" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('phreg.ph.name')} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="addr" className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {t('phreg.f.address')} <span className="text-destructive">*</span></Label>
                      <Input id="addr" value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t('phreg.ph.address')} />
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="pin">{t('phreg.f.pincode')} <span className="text-destructive">*</span></Label>
                        <Input id="pin" value={pincode} onChange={(e) => setPincode(e.target.value)} placeholder="411001" maxLength={6} inputMode="numeric" />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="city">{t('phreg.f.city')} <span className="text-destructive">*</span></Label>
                        <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} placeholder={t('phreg.ph.city')} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="st">{t('phreg.f.state')} <span className="text-destructive">*</span></Label>
                        <Input id="st" value={stateVal} onChange={(e) => setStateVal(e.target.value)} placeholder={t('phreg.ph.state')} />
                      </div>
                    </div>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-3">
                    <div className="rounded-md bg-secondary border border-border px-3 py-2 text-xs text-warning flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{t('phreg.licenseNotice')}</span>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lic" className="flex items-center gap-1"><FileText className="h-3.5 w-3.5" /> {t('phreg.f.license')} <span className="text-destructive">*</span></Label>
                      <Input id="lic" value={drugLicenseNumber} onChange={(e) => setDrugLicenseNumber(e.target.value)} placeholder="MH-XX-123456" />
                      <p className="text-[13px] text-muted-foreground">{t('phreg.hint.license')}</p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="hrs" className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" /> {t('phreg.f.hours')}</Label>
                      <Input id="hrs" value={operatingHours} onChange={(e) => setOperatingHours(e.target.value)} placeholder={t('phreg.ph.hours')} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bank">{t('phreg.f.bank')}</Label>
                      <Input id="bank" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} placeholder={t('phreg.ph.bank')} />
                      <p className="text-[13px] text-muted-foreground">{t('phreg.hint.bank')}</p>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 pt-2 border-t sm:flex-row sm:items-center sm:justify-between">
                  {step > 1 ? (
                    <Button type="button" variant="outline" onClick={back} disabled={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      <ArrowLeft className="h-4 w-4 mr-1.5" /> {t('common.back')}
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" onClick={goLogin} disabled={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      <ArrowLeft className="h-4 w-4 mr-1.5" /> {t('phreg.backToLogin')}
                    </Button>
                  )}
                  {step < 3 ? (
                    <Button type="button" onClick={next} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      {t('common.continue')} <ArrowRight className="h-4 w-4 ml-1.5" />
                    </Button>
                  ) : (
                    <Button type="button" onClick={submit} disabled={submitting} className="w-full whitespace-normal text-center leading-snug sm:w-auto">
                      {submitting ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-1.5" />}
                      {t('phreg.submit')}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>

            <p className="text-[13px] text-muted-foreground text-center">
              {t('phreg.footerNote')}
            </p>
          </>
        )}
      </main>

      <footer className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground mt-auto">
        {t('footer.made')} · <span className="font-medium">Swasth Network</span> · {new Date().getFullYear()}
      </footer>
    </div>
  )
}
