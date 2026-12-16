'use client'

import * as React from 'react'
import { HeartHandshake, Repeat, Users, Volume2 } from 'lucide-react'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { normalizeRoles, rememberLastRole, roleLabel, roleVoiceLine } from '@/lib/role-home'
import { speakLine } from '@/components/app/auth/number-pad'
import { toast } from 'sonner'

// Universal-login switcher, mountable in the shell (NOT topbar): one-tap
// role switch for multi-role identities and family-profile switch under
// the same login. Renders nothing confusing for single-role users without
// family profiles. Server authorizes every switch (DB re-check); this UI
// only asks. Landing voice guidance speaks once per role per tab.
interface FamilyProfile {
  id: string
  name: string
  relationship: string
  active: boolean
  consentGranted: boolean
  consentRequired: boolean
}

export function UniversalSwitcher() {
  const t = useT()
  const session = useAppStore((s) => s.session)
  const lang = useAppStore((s) => s.lang)
  const setSession = useAppStore((s) => s.setSession)
  const [family, setFamily] = React.useState<FamilyProfile[]>([])
  const [busy, setBusy] = React.useState(false)

  const roles = React.useMemo(
    () => normalizeRoles(session?.roles ?? [], session?.role),
    [session?.roles, session?.role],
  )

  React.useEffect(() => {
    if (!session || session.assistedBy) return
    let cancelled = false
    api
      .get<{ familyProfiles: FamilyProfile[] }>('/auth/universal')
      .then((res) => { if (!cancelled) setFamily(res.familyProfiles ?? []) })
      .catch(() => { /* switcher is optional chrome; never block the app */ })
    return () => { cancelled = true }
  }, [session?.userId, session?.familyMemberId])

  // Voice guidance on landing in a role home, once per tab per role.
  React.useEffect(() => {
    if (!session) return
    const key = `swasth-role-voice:${session.userId}:${session.role}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch { return }
    speakLine(roleVoiceLine(session.role, lang), lang)
  }, [session?.userId, session?.role, lang])

  if (!session) return null

  if (session.assistedBy) {
    return (
      <div className="mb-3 flex items-center gap-2 rounded-full bg-sw-mint px-4 py-2.5 text-base font-medium text-sw-forest" role="status">
        <HeartHandshake className="h-5 w-5 shrink-0" />
        <span>{t('uni.assisted.active')}</span>
      </div>
    )
  }

  const showRoles = roles.length > 1
  const showFamily = family.length > 1
  if (!showRoles && !showFamily) return null

  const switchRole = async (role: string) => {
    if (busy || role === session.role) return
    setBusy(true)
    try {
      const res = await api.post<{ session: any }>('/auth/switch-role', { role })
      rememberLastRole(session.userId, role)
      speakLine(roleVoiceLine(role, lang), lang)
      setSession(res.session) // lands directly in that role's home
    } catch (err: any) {
      toast.error(err?.message || t('common.error'))
      speakLine(err?.message || t('common.error'), lang)
    } finally {
      setBusy(false)
    }
  }

  const switchFamily = async (profile: FamilyProfile) => {
    if (busy || profile.active) return
    if (profile.consentRequired) {
      const msg = t('uni.consentNeeded')
      toast.error(msg)
      speakLine(msg, lang)
      return
    }
    setBusy(true)
    try {
      const res = await api.post<{ session: any; familyProfile: { name: string } }>('/auth/family-switch', {
        familyMemberId: profile.id,
      })
      // Keep the current screen; only the active profile claim changes.
      useAppStore.setState({ session: res.session })
      setFamily((prev) => prev.map((p) => ({ ...p, active: p.id === profile.id })))
      speakLine(res.familyProfile.name, lang)
    } catch (err: any) {
      toast.error(err?.message || t('common.error'))
      speakLine(err?.message || t('common.error'), lang)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-3 space-y-2">
      {showRoles && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('uni.switchRole')}>
          <span className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
            <Repeat className="h-4 w-4" /> {t('uni.switchRole')}:
          </span>
          {roles.map((role) => (
            <button
              key={role}
              type="button"
              disabled={busy}
              onClick={() => void switchRole(role)}
              aria-pressed={role === session.role}
              className={`pressable min-h-12 rounded-full border px-4 text-base font-semibold disabled:opacity-60 ${
                role === session.role
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background'
              }`}
            >
              {roleLabel(role, lang)}
            </button>
          ))}
          <button
            type="button"
            aria-label={t('uni.voice.listen')}
            onClick={() => speakLine(roleVoiceLine(session.role, lang), lang)}
            className="pressable flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border bg-background"
          >
            <Volume2 className="h-5 w-5" />
          </button>
        </div>
      )}
      {showFamily && (
        <div className="sw-phone-rail -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 min-[600px]:-mx-1 min-[600px]:px-1" role="group" aria-label={t('uni.switchFamily')}>
          <span className="hidden items-center gap-1 text-sm font-medium text-muted-foreground min-[600px]:flex">
            <Users className="h-4 w-4" /> {t('uni.switchFamily')}:
          </span>
          {family.map((profile) => (
            <button
              key={profile.id}
              type="button"
              disabled={busy}
              onClick={() => void switchFamily(profile)}
              aria-pressed={profile.active}
              className={`pressable min-h-12 max-w-[82vw] shrink-0 truncate whitespace-nowrap rounded-full border px-4 text-base font-semibold disabled:opacity-60 ${
                profile.active
                  ? 'border-transparent bg-sw-lime text-sw-forest'
                  : 'border-border bg-background'
              }`}
            >
              {profile.name}
              {profile.consentRequired ? ` (${t('uni.consentNeeded')})` : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
