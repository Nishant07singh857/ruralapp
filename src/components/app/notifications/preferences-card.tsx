'use client'

// Notification preferences card (audit item 59): offers on/off +
// push on/off. Transactional (OTP/order/care) hamesha on — note me
// saaf likha hai taaki user offers band karne se dare nahi.
import * as React from 'react'
import { BellRing, Megaphone } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { friendlyError } from '@/lib/friendly-error'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'

interface Preferences {
  marketingOptedOut: boolean
  marketingOptOutAt: string | null
  pushEnabled: boolean
}

export function NotificationPreferencesCard() {
  const t = useT()
  const [prefs, setPrefs] = React.useState<Preferences | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [loadFailed, setLoadFailed] = React.useState(false)
  const [nonce, setNonce] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setLoadFailed(false)
    api
      .get<{ preferences: Preferences }>('/notifications/preferences')
      .then((res) => {
        if (alive) setPrefs(res.preferences)
      })
      .catch(() => {
        if (alive) setLoadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [nonce])

  const update = async (patch: { marketingOptedOut?: boolean; pushEnabled?: boolean }) => {
    if (!prefs || saving) return
    const previous = prefs
    // Optimistic: switch turant palte, server mana kare to wapas.
    setPrefs({
      ...prefs,
      ...(patch.marketingOptedOut !== undefined
        ? { marketingOptedOut: patch.marketingOptedOut }
        : {}),
      ...(patch.pushEnabled !== undefined ? { pushEnabled: patch.pushEnabled } : {}),
    })
    setSaving(true)
    try {
      const res = await api.patch<{ preferences: Preferences }>(
        '/notifications/preferences',
        patch,
      )
      setPrefs(res.preferences)
      toast.success(t('notif.prefs.saved'))
    } catch (e: any) {
      setPrefs(previous)
      toast.error(friendlyError(e))
    } finally {
      setSaving(false)
    }
  }

  if (!prefs) {
    return (
      <Card variant="mint" className="p-focal-mint border-0 shadow-none">
        <CardContent className="px-5 py-4 sm:px-6">
          {loadFailed ? (
            <p role="alert" className="flex flex-wrap items-center gap-3 text-base font-bold text-destructive">
              {t('common.error')}
              <button type="button" onClick={() => setNonce((n) => n + 1)} className="min-h-12 rounded-full border border-destructive/50 px-4">
                {t('common.retry')}
              </button>
            </p>
          ) : (
            <p role="status" aria-busy="true" className="text-base text-sw-muted">{t('common.loading')}</p>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <Card variant="mint" className="p-focal-mint border-0 shadow-none">
      <CardContent className="space-y-4 px-5 sm:px-6">
        <h2 className="text-lg font-semibold text-sw-forest">{t('notif.prefs.title')}</h2>
        <div className="flex min-h-14 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest">
            <Megaphone className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <Label htmlFor="notif-offers" className="text-base font-medium text-sw-forest">
              {t('notif.prefs.offers')}
            </Label>
            <p className="text-sm leading-relaxed text-sw-muted">{t('notif.prefs.offersSub')}</p>
          </div>
          <Switch
            id="notif-offers"
            checked={!prefs.marketingOptedOut}
            disabled={saving}
            onCheckedChange={(on) => update({ marketingOptedOut: !on })}
            aria-label={t('notif.prefs.offers')}
          />
        </div>
        <div className="flex min-h-14 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sw-card text-sw-forest">
            <BellRing className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <Label htmlFor="notif-push" className="text-base font-medium text-sw-forest">
              {t('notif.prefs.push')}
            </Label>
            <p className="text-sm leading-relaxed text-sw-muted">{t('notif.prefs.pushSub')}</p>
          </div>
          <Switch
            id="notif-push"
            checked={prefs.pushEnabled}
            disabled={saving}
            onCheckedChange={(on) => update({ pushEnabled: on })}
            aria-label={t('notif.prefs.push')}
          />
        </div>
        <p className="text-sm leading-relaxed text-sw-muted">{t('notif.prefs.note')}</p>
      </CardContent>
    </Card>
  )
}
