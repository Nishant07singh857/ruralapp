'use client'

// Minimal profile screen (final-audit: /app/profile used to alias home,
// GET/PATCH /profile had no UI). Name + preferred language only —
// phone/email are login identities and stay read-only here.
import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { ENABLED_LANGUAGES, LANG_COVERAGE, type I18nLang } from '@/lib/i18n'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { LoadingState, ErrorState } from '@/components/design/states'
import { Check, FileText, LifeBuoy, Loader2, LogOut, Mail, Phone, Settings, ShieldCheck, Users } from 'lucide-react'
import { performLogout } from '@/lib/client-session'
import { toast } from 'sonner'
import { RowList, RowShell, useInFlightGuard } from './kit'
import { friendlyError } from '@/lib/friendly-error'
import { NotificationPreferencesCard } from '@/components/app/notifications/preferences-card'

interface ProfileUser {
  name: string
  email: string | null
  phone: string | null
  preferredLanguage: string | null
  patient?: {
    address: string | null
    pincode: string | null
    dob: string | null
    gender: string | null
  } | null
}

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()
}

export function ProfileView() {
  const t = useT()
  const guard = useInFlightGuard()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const setView = useAppStore((s) => s.setView)
  const [user, setUser] = React.useState<ProfileUser | null>(null)
  const [name, setName] = React.useState('')
  const [language, setLanguage] = React.useState<string>(lang)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [address, setAddress] = React.useState('')
  const [pincode, setPincode] = React.useState('')
  const [dob, setDob] = React.useState('')
  const [gender, setGender] = React.useState('')
  const [formError, setFormError] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get<{ user: ProfileUser }>('/profile')
      setUser(res.user)
      setName(res.user?.name || '')
      setAddress(res.user?.patient?.address || '')
      setPincode(res.user?.patient?.pincode || '')
      setDob(res.user?.patient?.dob ? res.user.patient.dob.slice(0, 10) : '')
      setGender(res.user?.patient?.gender || '')
      if (res.user?.preferredLanguage) setLanguage(res.user.preferredLanguage)
    } catch (e) {
      setError(friendlyError(e))
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const save = async () => {
    if (pincode && !/^[1-9]\d{5}$/.test(pincode.trim())) {
      setFormError(t('pat.validPincode')); return
    }
    if (dob && dob > new Date().toISOString().slice(0, 10)) {
      setFormError(t('pat.dobFuture')); return
    }
    setFormError('')
    if (!guard.tryStart('setSaving')) return
    setSaving(true)
    try {
      const res = await api.patch<{ user: ProfileUser }>('/profile', {
        name: name.trim(),
        preferredLanguage: language,
        patient: {
          address: address.trim() || undefined,
          pincode: pincode.trim() || undefined,
          dob: dob || undefined,
          gender: gender || undefined,
        },
      })
      try {
        if (address.trim() && pincode.trim()) {
          sessionStorage.setItem('swasth-delivery', JSON.stringify({ address: address.trim(), pincode: pincode.trim() }))
        }
      } catch { /* ignore */ }
      setUser(res.user)
      // Apply locally too (also re-persists; harmless) without voice announce.
      chooseLanguage(language as Lang, setLang, false)
      toast.success(t('profile.saved'))
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      guard.end('setSaving'); setSaving(false)
    }
  }

  if (loading && !user) return <LoadingState label={t('common.loading')} rows={2} />
  if (error) {
    return (
      <ErrorState
        title={t('common.error')}
        description={error}
        action={
          <Button variant="outline" size="sm" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-10 text-sw-ink">
      {/* Identity header */}
      <header className="space-y-3">
        <Eyebrow>{t('pat2.profile.eyebrow')}</Eyebrow>
        <h1 className="text-[1.75rem] font-medium leading-[1.15] tracking-tight text-balance text-sw-forest sm:text-[2.125rem]">
          {t('profile.title')}
        </h1>
        <p className="max-w-prose text-base leading-relaxed text-sw-muted sm:text-lg">
          {t('pat2.profile.sub')}
        </p>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_1.15fr]">
        {/* Who you are — name editable, login identities read-only ledger */}
        <Card variant="forest" className="p-focal border-0 shadow-none">
          <CardContent className="space-y-5 px-5 sm:px-6">
            <div className="flex items-center gap-4">
              <span
                aria-hidden="true"
                className="flex size-16 shrink-0 items-center justify-center rounded-full bg-sw-lime text-xl font-semibold text-sw-forest"
              >
                {initials(user?.name || name || '?')}
              </span>
              <p className="min-w-0 break-words text-2xl font-medium leading-snug tracking-tight text-sw-cream">
                {user?.name || name}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="profile-name" className="text-sw-cream">{t('profile.name')}</Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </div>

            {(user?.phone || user?.email) && (
              <dl className="divide-y divide-white/15 border-y border-white/15">
                {user?.phone && (
                  <div className="flex min-h-14 items-center gap-3 py-2">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sw-lime">
                      <Phone className="size-5" aria-hidden="true" />
                    </span>
                    <dd className="min-w-0 truncate text-base font-medium">{user.phone}</dd>
                  </div>
                )}
                {user?.email && (
                  <div className="flex min-h-14 items-center gap-3 py-2">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-sw-lime">
                      <Mail className="size-5" aria-hidden="true" />
                    </span>
                    <dd className="min-w-0 truncate text-base font-medium">{user.email}</dd>
                  </div>
                )}
              </dl>
            )}
          </CardContent>
        </Card>

        {/* Language — the hero setting: one tap per language, in its own
            script. Same state + save flow as the old <select>. */}
        <Card variant="mint" className="p-focal-mint border-0 shadow-none">
          <CardContent className="space-y-4 px-5 sm:px-6">
            <div className="space-y-1">
              <p id="profile-language-label" className="flex items-center gap-2 ps-1 text-sm leading-snug font-semibold text-sw-ink text-lg text-sw-forest">
                {t('profile.language')}
              </p>
              <p className="text-base leading-relaxed text-sw-muted">
                {t('pat2.profile.languageSub')}
              </p>
            </div>
            <div
              role="group"
              aria-labelledby="profile-language-label"
              className="flex flex-wrap gap-2"
            >
              {ENABLED_LANGUAGES.map((info) => {
                const selected = language === info.code
                const beta = LANG_COVERAGE[info.code as I18nLang]?.beta
                return (
                  <button
                    key={info.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setLanguage(info.code)}
                    className={
                      selected
                        ? 'inline-flex min-h-12 items-center gap-2 rounded-full bg-sw-forest px-5 py-2 text-base font-semibold text-sw-cream dark:bg-sw-lime dark:text-sw-forest transition-[color,background-color,transform] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none motion-safe:active:scale-[0.98]'
                        : 'inline-flex min-h-12 items-center gap-2 rounded-full border border-sw-hairline bg-sw-card px-5 py-2 text-base font-medium text-sw-forest transition-[color,background-color,transform] hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:outline-none motion-safe:active:scale-[0.98]'
                    }
                  >
                    {selected && <Check className="size-5 shrink-0 text-sw-lime" aria-hidden="true" />}
                    <span>{info.nativeName}</span>
                    <span className={selected ? 'text-sm text-sw-cream/75' : 'text-sm text-sw-muted'}>
                      {info.englishName}
                    </span>
                    {beta ? (
                      <span className={`rounded-full px-2 py-0.5 text-sm font-bold uppercase tracking-wide ${selected ? 'bg-white/15 text-sw-lime' : 'bg-[#f3e9d2] text-[#6e4f0e]'}`}>
                        {t('lang.beta')}
                      </span>
                    ) : null}
                  </button>
                )
              })}
            </div>
            {LANG_COVERAGE[language as I18nLang]?.beta ? (
              <p role="note" className="text-sm leading-relaxed text-sw-muted">
                {t('lang.betaNote')}. {t('lang.machineDraft')}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="space-y-4 px-5 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold text-sw-forest">{t('pat.savedAddress')}</h2>
            <p className="mt-0.5 text-base text-sw-muted">{t('pat.savedAddressHint')}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-address">{t('cart.address')}</Label>
            <Input id="profile-address" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="profile-pincode">{t('cart.pincode')}</Label>
              <Input
                id="profile-pincode" value={pincode} inputMode="numeric" autoComplete="postal-code"
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="110001"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="profile-dob">{t('pat.dateOfBirth')}</Label>
              <Input
                id="profile-dob" type="date" value={dob}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => setDob(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="profile-gender">{t('pat.gender')}</Label>
              <select
                id="profile-gender" value={gender} onChange={(e) => setGender(e.target.value)}
                className="min-h-12 w-full rounded-2xl border border-input bg-sw-card px-4 text-base text-sw-ink"
              >
                <option value="">{t('pat.selectGender')}</option>
                <option value="male">{t('pat.male')}</option>
                <option value="female">{t('pat.female')}</option>
                <option value="other">{t('pat.other')}</option>
              </select>
            </div>
          </div>
          {formError && <p role="alert" className="text-base font-semibold text-destructive">{formError}</p>}
        </CardContent>
      </Card>

      {/* Notification opt-out: offers + push switches (transactional always on) */}
      <NotificationPreferencesCard />

      {/* Settings rows (showcase profile) — hairlines, one tap each */}
      <RowList>
        {[
          { icon: Users, title: t('nav.family'), sub: t('pat3.profile.familySub'), view: 'family' as const },
          { icon: FileText, title: t('nav.records'), sub: t('pat3.profile.recordsSub'), view: 'records' as const },
          { icon: ShieldCheck, title: t('privacy.title'), sub: t('pat3.profile.privacySub'), view: 'consents' as const },
          { icon: LifeBuoy, title: t('nav.support'), sub: t('pat3.profile.supportSub'), view: 'support' as const },
          { icon: Settings, title: t('common.settings'), sub: t('common.settings'), view: 'settings' as const },
        ].map((row) => (
          <RowShell
            key={row.view}
            leading={
              <span className="p-disc p-disc-mint size-12">
                <row.icon className="size-6" aria-hidden />
              </span>
            }
            title={row.title}
            sub={row.sub}
            onClick={() => setView(row.view)}
          />
        ))}
      </RowList>

      <div className="p-focal flex flex-wrap items-center justify-between gap-4 p-6 sm:p-8">
        <div className="min-w-0">
          <p className="text-xl font-semibold text-sw-cream">{t('pat3.profile.helpTitle')}</p>
          <p className="mt-0.5 text-base text-sw-cream/85">{t('pat3.profile.helpBody')}</p>
        </div>
        <ArrowButton size="sm" variant="lime" onClick={() => setView('support')}>
          {t('nav.support')}
        </ArrowButton>
      </div>

      <ArrowButton
        onClick={save}
        disabled={saving || !name.trim()}
        className="w-full justify-between sm:w-auto sm:min-w-64"
      >
        {saving ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="size-5 animate-spin" aria-hidden="true" />
            {t('common.loading')}
          </span>
        ) : (
          t('profile.save')
        )}
      </ArrowButton>

      <button type="button" onClick={() => { void performLogout() }} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-destructive/40 px-6 text-base font-semibold text-destructive outline-none transition-colors hover:bg-destructive/10 focus-visible:ring-[3px] focus-visible:ring-destructive/40 sm:w-auto sm:min-w-64">
        <LogOut className="size-5" aria-hidden />
        {t('common.logout')}
      </button>
    </div>
  )
}
