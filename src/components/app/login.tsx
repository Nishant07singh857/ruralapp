'use client'

import * as React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAppStore } from '@/store/app-store'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'
import { Loader2, HeartPulse, Stethoscope, Pill, ShieldCheck, Globe, Phone, Mail, Lock, Store, Gift, KeyRound } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { PhoneOtpLogin } from '@/components/app/auth/phone-otp'

// Demo quick-logins are opt-in only (local/demo builds). Default off so
// production never exposes demo accounts or a prefilled demo password.
const DEMO_LOGIN_ENABLED = process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN === 'true'

const DEMO_ACCOUNTS = [
  { role: 'PATIENT', email: 'rahul@example.com', label: 'Patient — Rahul Sharma' },
  { role: 'PHARMACY_ADMIN', email: 'pharmacy@carewell.in', label: 'Pharmacy — Carewell Pharmacy' },
  { role: 'DOCTOR', email: 'doctor@mehraclinic.in', label: 'Doctor — Dr. Priya Mehra' },
  { role: 'DELIVERY_PARTNER', email: 'delivery@swasth.in', label: 'Delivery — Rajesh Kumar' },
  { role: 'ADMIN', email: 'admin@swasth.in', label: 'Admin — Platform admin' },
]

export function LoginScreen() {
  const t = useT()
  const setSession = useAppStore((s) => s.setSession)
  const setLang = useAppStore((s) => s.setLang)
  const setView = useAppStore((s) => s.setView)
  const setAuthView = useAppStore((s) => s.setAuthView)
  const lang = useAppStore((s) => s.lang)
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState(DEMO_LOGIN_ENABLED ? 'demo' : '')
  const [loading, setLoading] = React.useState(false)
  const [refCode, setRefCode] = React.useState<string | null>(null)
  // Phone OTP is the primary patient login; email is secondary.
  const [mode, setMode] = React.useState<'phone' | 'email'>('phone')

  // Show a referral banner if URL has ?ref=CODE
  React.useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const ref = url.searchParams.get('ref')
    if (ref) setRefCode(ref.toUpperCase())
  }, [])

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email || !password) return
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/login', { email, password })
      setSession(res.session)
      toast.success(`Welcome, ${res.user.name}`)
    } catch (err: any) {
      toast.error(err?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  const quickLogin = async (e: string) => {
    if (!DEMO_LOGIN_ENABLED) return
    setEmail(e)
    setPassword('demo')
    setLoading(true)
    try {
      const res = await api.post<{ session: any; user: any }>('/auth/login', { email: e, password: 'demo' })
      setSession(res.session)
      toast.success(`Welcome, ${res.user.name}`)
    } catch (err: any) {
      toast.error(err?.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen app-sticky-footer-wrapper bg-gradient-to-br from-emerald-50 via-background to-teal-50">
      {/* Header */}
      <header className="border-b border-border/60 bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-10">
        <div className="mx-auto max-w-6xl px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
              <HeartPulse className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold tracking-tight">{t('app.name')}</div>
              <div className="text-xs text-muted-foreground">{t('app.tagline')}</div>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}>
            <Globe className="h-4 w-4 mr-1.5" />
            {lang === 'en' ? 'हिंदी' : 'English'}
          </Button>
        </div>
      </header>

      {/* Hero + login */}
      <main className="flex-1 mx-auto max-w-6xl px-4 py-10 md:py-16 grid md:grid-cols-2 gap-10 items-center">
        {/* Hero copy */}
        <section className="space-y-5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" /> Verified pharmacies only
          </div>
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight">
            Find your medicine, even when your local pharmacy is out.
          </h1>
          <p className="text-muted-foreground text-base md:text-lg">
            Search across a network of verified pharmacies, broadcast a request when stock is low, compare availability & price, get transparent fulfilment — pickup or delivery.
          </p>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <Feature icon={Pill} title="Medicine discovery" desc="Search by name, salt, brand, generic" />
            <Feature icon={Stethoscope} title="Doctor consultations" desc="Verified doctors, digital Rx" />
            <Feature icon={ShieldCheck} title="Rx verification" desc="Pharmacist-led, never auto-dispensed" />
            <Feature icon={HeartPulse} title="Health records vault" desc="Patient-controlled, consent-driven" />
          </ul>
          <div className="text-xs text-muted-foreground bg-amber-50 border border-amber-200 rounded-lg p-3">
            <strong className="text-amber-900">For emergencies:</strong> call 112 (India). This platform is not an emergency-response service.
          </div>
        </section>

        {/* Login card */}
        <section>
          <Card className="shadow-lg border-border/60">
            <CardHeader>
              <CardTitle className="text-xl">{t('login.title')}</CardTitle>
              <CardDescription>{t('login.subtitle')}</CardDescription>
            </CardHeader>
            <CardContent>
              {mode === 'phone' ? (
                <>
                  {refCode && (
                    <div className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-start gap-2">
                      <Gift className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <div>
                        You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
                      </div>
                    </div>
                  )}
                  <PhoneOtpLogin onDone={(session) => setSession(session)} />
                  <button
                    type="button"
                    onClick={() => setMode('email')}
                    className="mt-3 min-h-11 w-full text-sm font-medium text-primary hover:underline"
                  >
                    {t('login.withEmail')}
                  </button>
                </>
              ) : (
              <>
              <form onSubmit={doLogin} className="space-y-3">
                {refCode && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-start gap-2">
                    <Gift className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <div>
                      You were referred with code <span className="font-mono font-semibold">{refCode}</span>. {t('ref.note')}
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> {t('login.email')}</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password" className="flex items-center gap-1"><Lock className="h-3.5 w-3.5" /> {t('login.password')}</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={DEMO_LOGIN_ENABLED ? 'demo' : '••••••••'}
                    autoComplete="current-password"
                  />
                  {DEMO_LOGIN_ENABLED && (
                    <p className="text-xs text-muted-foreground">{t('login.password.hint')}</p>
                  )}
                </div>
                <div className="flex justify-end -mt-2">
                  <button
                    type="button"
                    onClick={() => setAuthView('forgot')}
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                  >
                    <KeyRound className="h-3 w-3" />
                    {t('auth.forgot.link')}
                  </button>
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  {t('login.submit')}
                </Button>
              </form>
              <button
                type="button"
                onClick={() => setMode('phone')}
                className="mt-3 min-h-11 w-full text-sm font-medium text-primary hover:underline"
              >
                {t('login.withPhone')}
              </button>
              </>
              )}

              {DEMO_LOGIN_ENABLED && (
              <div className="mt-5">
                <div className="text-xs uppercase tracking-wide text-muted-foreground mb-2">{t('login.demo')}</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {DEMO_ACCOUNTS.map((a) => (
                    <button
                      key={a.email}
                      type="button"
                      disabled={loading}
                      onClick={() => quickLogin(a.email)}
                      className="flex items-center justify-between rounded-md border border-border/60 bg-background px-3 py-2 text-left text-sm hover:bg-accent transition disabled:opacity-60"
                    >
                      <span>{a.label}</span>
                      <span className="text-xs text-muted-foreground">{a.email}</span>
                    </button>
                  ))}
                </div>
              </div>
              )}

              <div className="mt-4 pt-4 border-t">
                <button
                  type="button"
                  onClick={() => setView('pharmacy-register')}
                  className="w-full flex items-center justify-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900 hover:bg-emerald-100 transition"
                >
                  <Store className="h-4 w-4" />
                  {t('phreg.registerPharmacy')}
                </button>
                <p className="text-[11px] text-muted-foreground text-center mt-1.5">
                  {t('phreg.registerHint')}
                </p>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>

      <footer className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground mt-auto">
        {t('footer.made')} · <span className="font-medium">Swasth Network</span> · {new Date().getFullYear()}
      </footer>
    </div>
  )
}

function Feature({ icon: Icon, title, desc }: { icon: React.ComponentType<{ className?: string }>; title: string; desc: string }) {
  return (
    <li className="flex items-start gap-2.5">
      <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
        <Icon className="h-4.5 w-4.5" />
      </div>
      <div>
        <div className="font-medium leading-tight">{title}</div>
        <div className="text-sm text-muted-foreground leading-tight">{desc}</div>
      </div>
    </li>
  )
}
