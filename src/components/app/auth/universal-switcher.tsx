'use client'

import * as React from 'react'
import { Check, HeartHandshake, Repeat, Users, Volume2 } from 'lucide-react'
import { api } from '@/lib/api-client'
import { useAppStore } from '@/store/app-store'
import { useT } from '@/components/app/common/use-t'
import { normalizeRoles, rememberLastRole, roleLabel, roleVoiceLine } from '@/lib/role-home'
import { speakLine } from '@/components/app/auth/speak-line'
import { toast } from 'sonner'
import { friendlyError } from '@/lib/friendly-error'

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
      <div className="mb-3 flex items-center gap-2.5 rounded-full border border-sw-olive/25 bg-sw-mint px-4 py-2.5 text-base font-semibold text-sw-forest" role="status">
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
      toast.error(friendlyError(err, t('common.error')))
      speakLine(friendlyError(err, t('common.error')), lang)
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
      toast.error(friendlyError(err, t('common.error')))
      speakLine(friendlyError(err, t('common.error')), lang)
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
              className={`pressable inline-flex min-h-12 items-center gap-1.5 rounded-full border px-4 text-base font-semibold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60 ${
                role === session.role
                  ? 'border-transparent bg-sw-forest text-white shadow-[0_14px_28px_-18px_rgba(11,59,54,0.7)]'
                  : 'border-border bg-background hover:border-sw-olive/50 hover:bg-sw-sage'
              }`}
            >
              {role === session.role ? <Check className="h-4 w-4 shrink-0 text-sw-lime" aria-hidden /> : null}
              {roleLabel(role, lang)}
            </button>
          ))}
          <button
            type="button"
            aria-label={t('uni.voice.listen')}
            onClick={() => speakLine(roleVoiceLine(session.role, lang), lang)}
            className="pressable flex min-h-12 min-w-12 items-center justify-center rounded-full border border-border bg-background outline-none transition duration-200 ease-out hover:border-sw-olive/50 hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"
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
          {/* Active profile first: on a phone rail the selected chip must
              be fully visible on load, never cut off at the edge. */}
          {[...family].sort((a, b) => Number(b.active) - Number(a.active)).map((profile) => (
            <button
              key={profile.id}
              type="button"
              disabled={busy}
              onClick={() => void switchFamily(profile)}
              aria-pressed={profile.active}
              className={`pressable inline-flex min-h-12 max-w-[min(72vw,17rem)] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border py-1 pe-3.5 ps-1 text-sm font-semibold outline-none transition duration-200 ease-out focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 disabled:opacity-60 ${
                profile.active
                  ? 'border-transparent bg-sw-lime text-sw-forest shadow-[0_14px_28px_-18px_rgba(11,59,54,0.6)]'
                  : 'border-border bg-background hover:border-sw-olive/50 hover:bg-sw-sage'
              }`}
            >
              <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${profile.active ? 'bg-sw-forest text-sw-lime' : 'bg-sw-mint text-sw-forest'}`}>
                {profile.name.charAt(0)}
              </span>
              <span className="min-w-0 max-w-[9.5rem] truncate">{profile.name}</span>
              {profile.consentRequired ? (
                <span className="hidden shrink-0 rounded-full bg-sw-sage px-2 py-0.5 text-sm font-bold text-sw-forest min-[600px]:inline-block">{t('uni.consentNeeded')}</span>
              ) : null}
              {profile.active ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
