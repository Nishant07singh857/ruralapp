'use client'

// Minimal profile screen (final-audit: /app/profile used to alias home,
// GET/PATCH /profile had no UI). Name + preferred language only —
// phone/email are login identities and stay read-only here.
import * as React from 'react'
import { useAppStore, type Lang } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { ENABLED_LANGUAGES } from '@/lib/i18n'
import { chooseLanguage } from '@/components/app/layout/language-picker'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LoadingState, ErrorState } from '@/components/app/common/states'
import { toast } from 'sonner'

interface ProfileUser {
  name: string
  email: string | null
  phone: string | null
  preferredLanguage: string | null
}

export function ProfileView() {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const setLang = useAppStore((s) => s.setLang)
  const [user, setUser] = React.useState<ProfileUser | null>(null)
  const [name, setName] = React.useState('')
  const [language, setLanguage] = React.useState<string>(lang)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get<{ user: ProfileUser }>('/profile')
      setUser(res.user)
      setName(res.user?.name || '')
      if (res.user?.preferredLanguage) setLanguage(res.user.preferredLanguage)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => { load() }, [load])

  const save = async () => {
    setSaving(true)
    try {
      const res = await api.patch<{ user: ProfileUser }>('/profile', {
        name: name.trim(),
        preferredLanguage: language,
      })
      setUser(res.user)
      // Apply locally too (also re-persists; harmless) without voice announce.
      chooseLanguage(language as Lang, setLang, false)
      toast.success(t('profile.saved'))
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <LoadingState message={t('common.loading')} />
  if (error) return <ErrorState message={error} onRetry={load} />

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('profile.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">{t('profile.name')}</Label>
            <Input
              id="profile-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-12 text-base"
              autoComplete="name"
            />
          </div>
          {(user?.phone || user?.email) && (
            <p className="text-sm text-muted-foreground">
              {[user?.phone, user?.email].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="profile-language">{t('profile.language')}</Label>
            <select
              id="profile-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="min-h-12 w-full rounded-md border border-input bg-background px-3 text-base"
            >
              {ENABLED_LANGUAGES.map((info) => (
                <option key={info.code} value={info.code}>
                  {info.nativeName} ({info.englishName})
                </option>
              ))}
            </select>
          </div>
          <Button onClick={save} disabled={saving || !name.trim()} className="min-h-12 w-full text-base">
            {saving ? '…' : t('profile.save')}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
