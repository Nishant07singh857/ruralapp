'use client'

// DPDP privacy rights panel (90-day partition D): AI/marketing consent
// toggles, data export download, erasure request, grievance submit/track.
// Copy lives in pat2.privacy.* keys (en wording unchanged from the
// original hard-coded labels; hi supplied in the Wave 2 handoff).
import * as React from 'react'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { ShowMore, fmtDate, statusLabel, tOr, useInFlightGuard, useVisibleCount } from './kit'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { ArrowButton } from '@/components/design/arrow-button'
import { Eyebrow } from '@/components/design/eyebrow'
import { toast } from 'sonner'
import { Download, Trash2, MessageSquareWarning, Bot, Megaphone } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'

interface ConsentRow { id: string; scope: string; liveStatus: string }
interface Grievance { id: string; subject: string; status: string; resolveBy: string }
interface Officer { name: string | null; email: string | null; phone: string | null; configured: boolean }

export function PrivacyRightsPanel({ consents, reload }: { consents: ConsentRow[]; reload: () => void }) {
  const t = useT()
  const guard = useInFlightGuard()
  const { confirm, confirmDialog } = useConfirm()
  const [grievances, setGrievances] = React.useState<Grievance[]>([])
  const [officer, setOfficer] = React.useState<Officer | null>(null)
  const [subject, setSubject] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [busy, setBusy] = React.useState<string | null>(null)
  const visible = useVisibleCount(6, '')
  const consentRows = Array.isArray(consents) ? consents : []

  const hasActive = (scope: string) =>
    consentRows.some((c) => c.scope === scope && c.liveStatus === 'ACTIVE')
  const aiOn = hasActive('AI_PROCESSING')
  const marketingOn = hasActive('MARKETING')

  const loadGrievances = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: Grievance[]; officer: Officer }>('/privacy/grievances')
      setGrievances(Array.isArray(data.items) ? data.items : [])
      setOfficer(data.officer || null)
    } catch { /* officer contact is best-effort here */ }
  }, [])
  React.useEffect(() => { loadGrievances() }, [loadGrievances])

  const toggle = async (kind: 'ai' | 'marketing', on: boolean) => {
    if (!guard.tryStart(String(kind))) return
    setBusy(kind)
    try {
      if (on) {
        await api.post('/consents', kind === 'ai'
          ? { granteeType: 'AI_PROVIDER', scope: 'AI_PROCESSING' }
          : { granteeType: 'PLATFORM', scope: 'MARKETING' })
        toast.success(kind === 'ai' ? t('pat2.privacy.aiAllowed') : t('pat2.privacy.offersAllowed'))
      } else {
        const scope = kind === 'ai' ? 'AI_PROCESSING' : 'MARKETING'
        for (const c of consentRows.filter((x) => x.scope === scope && x.liveStatus === 'ACTIVE')) {
          await api.del(`/consents/${c.id}`)
        }
        toast.success(t('pat2.privacy.withdrawn'))
      }
      reload()
    } catch (e) { toast.error(friendlyError(e)) } finally { guard.end(kind); setBusy(null) }
  }

  const exportData = () => {
    if (!guard.tryStart('export')) return
    setBusy('export')
    window.location.href = '/api/v1/privacy/export'
    // Download navigation does not unmount; release after a beat so a
    // failed export can be retried.
    window.setTimeout(() => { guard.end('export'); setBusy(null) }, 3000)
  }

  const requestErasure = async () => {
    if (!await confirm(t('pat2.privacy.erasureConfirm'), { destructive: true })) return
    if (!guard.tryStart(String('erasure'))) return
    setBusy('erasure')
    try {
      await api.post('/privacy/erasure', { confirm: true })
      toast.success(t('pat2.privacy.erasureSubmitted'))
    } catch (e) { toast.error(friendlyError(e)) } finally { guard.end('erasure'); setBusy(null) }
  }

  const submitGrievance = async () => {
    if (subject.trim().length < 3 || description.trim().length < 3) {
      toast.error(t('pat2.privacy.grievanceMissing'))
      return
    }
    if (!guard.tryStart(String('grievance'))) return
    setBusy('grievance')
    try {
      await api.post('/privacy/grievances', { category: 'PRIVACY', subject, description })
      toast.success(t('pat2.privacy.grievanceSubmitted'))
      setSubject(''); setDescription('')
      await loadGrievances()
    } catch (e) { toast.error(friendlyError(e)) } finally { guard.end('grievance'); setBusy(null) }
  }

  const toggleRow = (
    kind: 'ai' | 'marketing', on: boolean, icon: React.ReactNode, title: string, desc: string,
  ) => (
    <div className="flex flex-wrap items-start justify-between gap-4 py-5">
      <div className="flex min-w-0 flex-1 basis-64 gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
          {icon}
        </span>
        <div className="min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-sw-forest">
            {title}
            <Badge variant={on ? 'lime' : 'secondary'}>
              {on ? t('pat2.privacy.allowed') : t('pat2.privacy.off')}
            </Badge>
          </p>
          <p className="max-w-prose text-base leading-relaxed text-sw-muted">{desc}</p>
        </div>
      </div>
      <Button
        size="sm"
        variant="outline"
        disabled={busy === kind}
        onClick={() => toggle(kind, !on)}
        className={on ? 'border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive' : undefined}
      >
        {on ? t('pat2.privacy.withdraw') : t('pat2.privacy.allow')}
      </Button>
    </div>
  )

  return (
    <Card className="p-card p-rise">
      {confirmDialog}
      <CardContent className="space-y-2 px-5 sm:px-6">
        <div className="space-y-2 pb-2">
          <Eyebrow>{t('pat2.privacy.eyebrow')}</Eyebrow>
          <h2 className="text-2xl font-medium tracking-tight text-sw-forest">
            {t('pat2.privacy.title')}
          </h2>
        </div>

        <div className="divide-y divide-sw-hairline border-y border-sw-hairline">
          {toggleRow('ai', aiOn, <Bot className="size-6" aria-hidden="true" />, t('pat2.privacy.aiTitle'),
            t('pat2.privacy.aiDesc'))}
          {toggleRow('marketing', marketingOn, <Megaphone className="size-6" aria-hidden="true" />, t('pat2.privacy.marketingTitle'),
            t('pat2.privacy.marketingDesc'))}
        </div>

        <div className="flex flex-wrap gap-2 pt-4">
          <Button size="sm" variant="outline" onClick={exportData} disabled={busy === 'export'}>
            <Download className="size-5" aria-hidden="true" /> {t('pat2.privacy.downloadData')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy === 'erasure'}
            onClick={requestErasure}
            className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-5" aria-hidden="true" /> {t('pat2.privacy.requestDeletion')}
          </Button>
        </div>

        <div className="space-y-4 pt-6">
          <h3 className="flex items-center gap-3 text-lg font-semibold text-sw-forest">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sw-sage text-sw-forest">
              <MessageSquareWarning className="size-5" aria-hidden="true" />
            </span>
            {t('pat2.privacy.grievance')}
          </h3>
          {officer?.configured
            ? (
              <p className="text-base leading-relaxed text-sw-muted">
                {t('pat2.privacy.officer', {
                  name: officer.name || '',
                  email: officer.email || '',
                })}
                {officer.phone ? ` · ${officer.phone}` : ''}
              </p>
            )
            : <p className="text-base leading-relaxed text-sw-muted">{t('pat2.privacy.officerPending')}</p>}
          <div className="grid gap-4">
            <div className="space-y-2">
              <Label htmlFor="grievance-subject">{t('pat2.privacy.subject')}</Label>
              <Input id="grievance-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="grievance-desc">{t('pat2.privacy.description')}</Label>
              <Input id="grievance-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
            </div>
            <ArrowButton
              className="justify-between justify-self-start"
              disabled={busy === 'grievance'}
              onClick={submitGrievance}
            >
              {t('pat2.privacy.submitGrievance')}
            </ArrowButton>
          </div>
          {grievances.length > 0 && (
            <ul className="divide-y divide-sw-hairline border-t border-sw-hairline">
              {grievances.slice(0, visible.count).map((g) => (
                <li key={g.id} className="flex flex-wrap items-center gap-3 py-3 text-base">
                  <span className="min-w-0 flex-1 basis-48 font-medium text-sw-forest">{g.subject}</span>
                  <Badge variant="secondary">{statusLabel(t, 'pat2.privacy.grievanceStatus', g.status)}</Badge>
                  <span className="text-sm text-sw-muted">
                    {t('pat2.privacy.resolveBy', { date: fmtDate(g.resolveBy) })}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ShowMore shown={Math.min(visible.count, grievances.length)} total={grievances.length}
            onMore={visible.showMore} label={tOr(t, 'pat2.common.showMore', 'Show more')}
            countLabel={tOr(t, 'pat2.common.showing', `Showing ${Math.min(visible.count, grievances.length)} of ${grievances.length}`, { shown: Math.min(visible.count, grievances.length), total: grievances.length })} />
        </div>
      </CardContent>
    </Card>
  )
}
