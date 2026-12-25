'use client'

// Minimal admin privacy queue (90-day partition D): erasure requests,
// grievances, low-confidence AI review items. Rendered inside AdminAudit.
import * as React from 'react'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { AdminHero, AgePill, BarRow, SkeletonRows } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { ErrorState } from '@/components/app/common/states'
import { ShieldCheck } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'
import { fmtDateTime, fmtDate } from '@/components/app/common/format-date'

interface Queue {
  erasure: any[]; grievance: any[]; aiReview: any[]
  schemaPending: { erasure: boolean; grievance: boolean; aiReview: boolean }
}

export function AdminPrivacyQueue() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [queue, setQueue] = React.useState<Queue | null>(null)
  const [failed, setFailed] = React.useState(false)
  // Sensitive erasure confirmation (HIGH 21): typed phrase + reason.
  const [confirming, setConfirming] = React.useState<string | null>(null)
  const [confirmText, setConfirmText] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const idemRef = React.useRef<Record<string,string>>({})
  const load = React.useCallback(async () => {
    setFailed(false)
    try { setQueue(await api.get<Queue>('/admin/privacy')) } catch { setQueue(null); setFailed(true) }
  }, [])
  React.useEffect(() => { load() }, [load])

  const act = async (kind: string, id: string, action: string) => {
    if (busyId) return
    if (['APPROVED','REJECTED','RESOLVED'].includes(action) && !(await confirm(`${t(`adm.status.${action}`)}?`, { destructive: action === 'REJECTED' }))) return
    setBusyId(id)
    try {
      // api-client has no patch helper in all builds; use post-style fetch via api.get fallback is wrong — use direct fetch.
      const res = await fetch('/api/v1/admin/privacy', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'EXECUTE'
          ? { kind, id, action, confirmText: confirmText.trim(), reason: reason.trim(), idempotencyKey: (idemRef.current[id] ??= `erasure:${id}:${crypto.randomUUID()}`) }
          : { kind, id, action }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error?.message || t('admin4.privacy.actionFailed'))
      setConfirming(null); setConfirmText(''); setReason('')
      toast.success(t(`adm.status.${action}`) || action)
      await load()
    } catch (e: any) { toast.error(friendlyError(e)) } finally { setBusyId(null) }
  }

  if (failed) return <ErrorState message={t('common.error')} onRetry={load} />
  if (!queue) return <SkeletonRows label={t('common.loading')} rows={4} />
  const waiting = queue.erasure.length + queue.grievance.length + queue.aiReview.length
  const section = (title: string, pending: boolean, rows: React.ReactNode) => (
    <div className="space-y-2.5">
      <h3 className="flex flex-wrap items-center gap-2 text-xl font-bold tracking-tight text-sw-forest">
        {title}
        {pending && <Badge variant="secondary">{t('common.loading')}</Badge>}
      </h3>
      {rows}
    </div>
  )
  const empty = (
    <p className="flex min-h-12 items-center gap-2 rounded-full bg-sw-sage px-4 text-base font-medium text-sw-forest">
      <ShieldCheck className="size-5 shrink-0 text-sw-olive" aria-hidden="true" />
      {t('admin4.privacy.nothingWaiting')}
    </p>
  )

  return (
    <div className="space-y-4 pb-6">
      {confirmDialog}
      <AdminHero
        eyebrow={t('admin4.privacy.eyebrow')}
        title={t('admin4.privacy.privacyQueueDPDPAIReview')}
        value={waiting}
        valueLabel={t('admin4.privacy.queueLabel')}
        action={<Button variant="outline" size="sm" onClick={load} className="min-h-12 rounded-full px-5">{t('common.refresh')}</Button>}
      />
      <SectionCard>
      <div className="space-y-6">
        {section(t('admin4.privacy.erasure'), queue.schemaPending.erasure,
          queue.erasure.length === 0 ? empty : queue.erasure.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-card border border-sw-hairline bg-sw-card p-4 text-base transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)]">
              <span className="min-w-0 break-all font-medium">{t('admin4.privacy.patientId', { id: r.patientId })}</span><Badge variant="secondary">{t(`adm.status.${r.status}`) || r.status}</Badge>
              <AgePill iso={r.createdAt} t={t} />
              <span className="text-sm tabular-nums text-sw-muted">{fmtDateTime(r.createdAt)}</span>
              {r.status === 'PENDING' && <Button size="sm" className="min-h-12" variant="outline" onClick={() => act('erasure', r.id, 'UNDER_REVIEW')}>{t('admin4.dashboard.review')}</Button>}
              {['PENDING','UNDER_REVIEW'].includes(r.status) && <Button size="sm" className="min-h-12" onClick={() => act('erasure', r.id, 'APPROVED')}>{t('admin.approve')}</Button>}
              {r.status === 'APPROVED' && <Button size="sm" className="min-h-12" variant="destructive" onClick={() => { setConfirming(confirming === r.id ? null : r.id); setConfirmText(''); setReason('') }}>{t('admin4.privacy.executeErasure')}</Button>}
              {confirming === r.id && (
                <div className="w-full space-y-3 rounded-card border border-sw-hairline bg-sw-sage p-4 sm:p-5">
                  <p className="text-base leading-relaxed text-sw-ink">{t('adm.sensitive.erasureNote')}</p>
                  <div className="space-y-1.5">
                    <Label htmlFor={`erasure-reason-${r.id}`}>{t('adm.sensitive.reason')} *</Label>
                    <Input id={`erasure-reason-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} className="bg-sw-card text-base" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`erasure-confirm-${r.id}`}>{t('adm.sensitive.typeToConfirm', { phrase: 'EXECUTE ERASURE' })} *</Label>
                    <Input id={`erasure-confirm-${r.id}`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" className="bg-sw-card text-base" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="destructive" onClick={() => act('erasure', r.id, 'EXECUTE')} disabled={confirmText.trim() !== 'EXECUTE ERASURE' || reason.trim().length < 8} className="min-h-12 flex-1 sm:flex-none">
                      {t('adm.sensitive.confirmErasure')}
                    </Button>
                    <Button variant="outline" onClick={() => { setConfirming(null); setConfirmText(''); setReason('') }} className="min-h-12 flex-1 sm:flex-none">
                      {t('common.cancel')}
                    </Button>
                  </div>
                </div>
              )}
              {['PENDING','UNDER_REVIEW'].includes(r.status) && <Button size="sm" className="min-h-12" variant="outline" disabled={busyId === r.id} onClick={() => act('erasure', r.id, 'REJECTED')}>{t('admin.reject')}</Button>}
            </div>
          )))}
        {section(t('admin4.privacy.grievances'), queue.schemaPending.grievance,
          queue.grievance.length === 0 ? empty : queue.grievance.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center gap-2 rounded-card border border-sw-hairline bg-sw-card p-4 text-base transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)]">
              <span className="min-w-0 break-words font-medium">{g.subject}</span><Badge variant="secondary">{t(`adm.status.${g.status}`) || g.status}</Badge>
              <span className={`rounded-full px-2.5 py-1 text-sm font-bold ${new Date(g.resolveBy).getTime() < Date.now() && g.status !== 'RESOLVED' ? 'bg-destructive/10 text-destructive' : 'bg-sw-mint text-sw-forest'}`}>
                {t('admin4.privacy.resolveBy', { date: fmtDate(g.resolveBy) })}
              </span>
              {g.status === 'OPEN' && <Button size="sm" className="min-h-12" variant="outline" onClick={() => act('grievance', g.id, 'ACKNOWLEDGED')}>{t('admin4.privacy.acknowledge')}</Button>}
              <Button size="sm" className="min-h-12" onClick={() => act('grievance', g.id, 'RESOLVED')}>{t('admin4.privacy.resolve')}</Button>
            </div>
          )))}
        {section(t('admin4.privacy.aiReview'), queue.schemaPending.aiReview,
          queue.aiReview.length === 0 ? empty : queue.aiReview.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-card border border-sw-hairline bg-sw-card p-4 text-base transition-[transform,border-color,box-shadow] duration-200 hover:border-sw-olive/60 hover:shadow-[0_12px_28px_-18px_rgb(7_39_28/0.45)]">
              <span className="min-w-0 break-words font-medium">{r.feature}: {r.summary}</span>
              <span className="min-w-40 flex-1 basis-40">
                <BarRow label={t('admin6.privacy.confidence')} value={`${Math.round(r.confidence * 100)}%`} pct={r.confidence * 100} tone={r.confidence < 0.5 ? 'danger' : 'olive'} />
              </span>
              <Button size="sm" className="min-h-12" onClick={() => act('ai-review', r.id, 'ACCEPTED')}>{t('delivery.action.ACCEPTED')}</Button>
              <Button size="sm" className="min-h-12" variant="outline" onClick={() => act('ai-review', r.id, 'DISMISSED')}>{t('admin4.privacy.dismiss')}</Button>
            </div>
          )))}
      </div>
      </SectionCard>
    </div>
  )
}
