'use client'

import * as React from 'react'
import { WifiOff, RefreshCw, Trash2, Clock, AlertTriangle, Loader2, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/components/app/common/use-t'
import { useOnlineStatus } from '@/lib/offline/online'
import { useServiceWorkerUpdate } from '@/lib/offline/register-sw'
import {
  listDrafts,
  discardDraft,
  syncOutbox,
  subscribeOutbox,
  initOutboxAutoSync,
  type OutboxDraft,
} from '@/lib/offline/outbox'
import { cn } from '@/lib/utils'

/**
 * Mount points needed (worker A owns app-shell/layout; coordinator integrates):
 *   import { ServiceWorkerRegister, OfflineBanner } from '@/components/app/common/offline-banner'
 *   <ServiceWorkerRegister />            // once, anywhere in the shell
 *   <OfflineBanner />                    // directly under <Topbar />
 * <PendingDraftsList /> can be mounted in the patient "More" sheet / orders
 * view so saved drafts are always reachable (already included in
 * PatientMobileNav's More sheet).
 */

function useDrafts(): OutboxDraft[] {
  const [drafts, setDrafts] = React.useState<OutboxDraft[]>([])
  React.useEffect(() => {
    let alive = true
    const refresh = () => {
      listDrafts()
        .then((d) => {
          if (alive) setDrafts(d)
        })
        .catch(() => {
          if (alive) setDrafts([])
        })
    }
    refresh()
    const unsubscribe = subscribeOutbox(refresh)
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])
  return drafts
}

/** Registers the SW (production only), starts outbox auto-sync, offers updates. */
export function ServiceWorkerRegister() {
  const t = useT()
  const { updateReady, applyUpdate } = useServiceWorkerUpdate()
  const [dismissed, setDismissed] = React.useState(false)

  React.useEffect(() => {
    initOutboxAutoSync()
  }, [])

  if (!updateReady || dismissed) return null
  return (
    <div
      role="status"
      className="flex items-center gap-3 border-b border-border bg-primary/10 px-4 py-2 text-sm"
    >
      <Download className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="flex-1">{t('pwa.updateAvailable')}</span>
      <Button size="sm" className="min-h-12 px-4" onClick={applyUpdate}>
        {t('pwa.updateNow')}
      </Button>
      <Button size="sm" variant="ghost" className="min-h-12 px-3" onClick={() => setDismissed(true)}>
        {t('pwa.later')}
      </Button>
    </div>
  )
}

/** Slim bar shown while offline and/or while drafts are waiting to send. */
export function OfflineBanner() {
  const t = useT()
  const online = useOnlineStatus()
  const drafts = useDrafts()
  const [syncing, setSyncing] = React.useState(false)
  const waiting = drafts.filter((d) => d.status !== 'syncing').length

  React.useEffect(() => {
    initOutboxAutoSync()
  }, [])

  if (online && waiting === 0) return null

  const retry = async () => {
    setSyncing(true)
    try {
      await syncOutbox()
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-3 border-b px-4 py-2 text-sm',
        online
          ? 'border-border bg-muted/60 text-foreground'
          : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100'
      )}
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
      <span className="flex-1">
        {!online
          ? t('offline.banner')
          : t('offline.pendingCount', { count: waiting })}
        {!online && waiting > 0 ? ` ${t('offline.pendingCount', { count: waiting })}` : ''}
      </span>
      {online && waiting > 0 && (
        <Button size="sm" variant="outline" className="min-h-12 px-4" onClick={retry} disabled={syncing}>
          {syncing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          <span className="ml-1.5">{t('offline.retryNow')}</span>
        </Button>
      )}
    </div>
  )
}

/** Full pending-drafts list with honest per-draft status and manual retry. */
export function PendingDraftsList({ className }: { className?: string }) {
  const t = useT()
  const online = useOnlineStatus()
  const drafts = useDrafts()
  const [busy, setBusy] = React.useState<string | null>(null)

  const retryAll = async () => {
    setBusy('all')
    try {
      await syncOutbox()
    } finally {
      setBusy(null)
    }
  }

  const discard = async (id: string) => {
    setBusy(id)
    try {
      await discardDraft(id)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-label={t('offline.pendingTitle')} className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('offline.pendingTitle')}</h2>
        {drafts.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="min-h-12 px-4"
            onClick={retryAll}
            disabled={!online || busy !== null}
          >
            {busy === 'all' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            <span className="ml-1.5">{t('offline.retryNow')}</span>
          </Button>
        )}
      </div>

      {drafts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('offline.pendingEmpty')}</p>
      ) : (
        <ul className="space-y-2">
          {drafts.map((d) => (
            <li key={d.id} className="rounded-lg border border-border p-3">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{d.label}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    {t(d.kind === 'medicine-request' ? 'offline.kind.medicineRequest' : 'offline.kind.orderDraft')}
                    {' · '}
                    {new Date(d.createdAt).toLocaleString()}
                    {d.attempts > 0 ? ` · ${t('offline.attempts', { count: d.attempts })}` : ''}
                  </div>
                </div>
                <Badge
                  variant={d.status === 'failed' ? 'destructive' : 'secondary'}
                  className="shrink-0 gap-1"
                >
                  {d.status === 'syncing' ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  ) : d.status === 'failed' ? (
                    <AlertTriangle className="h-3 w-3" aria-hidden />
                  ) : (
                    <Clock className="h-3 w-3" aria-hidden />
                  )}
                  {t(`offline.status.${d.status}`)}
                </Badge>
              </div>

              {d.status === 'failed' && (
                <p className="mt-2 text-sm text-destructive" role="alert">
                  {d.lastErrorCode === 'LOGIN_NEEDED'
                    ? t('offline.loginNeeded')
                    : d.lastErrorCode === 'ONLINE_PAYMENT'
                      ? t('offline.onlinePaymentDraft')
                      : t('offline.serverRejected')}
                  {d.lastError ? <span className="block text-xs opacity-80">{d.lastError}</span> : null}
                </p>
              )}

              <div className="mt-2 flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-h-12 px-3 text-destructive hover:text-destructive"
                  onClick={() => discard(d.id)}
                  disabled={busy !== null || d.status === 'syncing'}
                  aria-label={`${t('common.discard')}: ${d.label}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  <span className="ml-1.5">{t('common.discard')}</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
