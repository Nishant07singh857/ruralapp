'use client'

// DPDP privacy rights panel (90-day partition D): AI/marketing consent
// toggles, data export download, erasure request, grievance submit/track.
// Labels are English until i18n keys land (listed in D-dpdp-ai.md handoff).
import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { Download, Trash2, MessageSquareWarning, Bot, Megaphone } from 'lucide-react'

interface ConsentRow { id: string; scope: string; liveStatus: string }
interface Grievance { id: string; subject: string; status: string; resolveBy: string }
interface Officer { name: string | null; email: string | null; phone: string | null; configured: boolean }

export function PrivacyRightsPanel({ consents, reload }: { consents: ConsentRow[]; reload: () => void }) {
  const [grievances, setGrievances] = React.useState<Grievance[]>([])
  const [officer, setOfficer] = React.useState<Officer | null>(null)
  const [subject, setSubject] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [busy, setBusy] = React.useState<string | null>(null)

  const hasActive = (scope: string) =>
    consents.some((c) => c.scope === scope && c.liveStatus === 'ACTIVE')
  const aiOn = hasActive('AI_PROCESSING')
  const marketingOn = hasActive('MARKETING')

  const loadGrievances = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: Grievance[]; officer: Officer }>('/privacy/grievances')
      setGrievances(data.items || [])
      setOfficer(data.officer || null)
    } catch { /* officer contact is best-effort here */ }
  }, [])
  React.useEffect(() => { loadGrievances() }, [loadGrievances])

  const toggle = async (kind: 'ai' | 'marketing', on: boolean) => {
    setBusy(kind)
    try {
      if (on) {
        await api.post('/consents', kind === 'ai'
          ? { granteeType: 'AI_PROVIDER', scope: 'AI_PROCESSING' }
          : { granteeType: 'PLATFORM', scope: 'MARKETING' })
        toast.success(kind === 'ai' ? 'AI processing allowed' : 'Offers allowed')
      } else {
        const scope = kind === 'ai' ? 'AI_PROCESSING' : 'MARKETING'
        for (const c of consents.filter((x) => x.scope === scope && x.liveStatus === 'ACTIVE')) {
          await api.del(`/consents/${c.id}`)
        }
        toast.success('Consent withdrawn — takes effect immediately')
      }
      reload()
    } catch (e: any) { toast.error(e.message) } finally { setBusy(null) }
  }

  const exportData = () => { window.location.href = '/api/v1/privacy/export' }

  const requestErasure = async () => {
    if (!window.confirm('Request deletion of your data? Orders/invoices kept under law will be retained; everything else will be erased after admin review.')) return
    setBusy('erasure')
    try {
      await api.post('/privacy/erasure', { confirm: true })
      toast.success('Erasure request submitted. We will review and update you.')
    } catch (e: any) { toast.error(e.message) } finally { setBusy(null) }
  }

  const submitGrievance = async () => {
    if (subject.trim().length < 3 || description.trim().length < 3) {
      toast.error('Please write a subject and description')
      return
    }
    setBusy('grievance')
    try {
      await api.post('/privacy/grievances', { category: 'PRIVACY', subject, description })
      toast.success('Grievance submitted. Acknowledgement within 72 hours, resolution within 30 days.')
      setSubject(''); setDescription('')
      await loadGrievances()
    } catch (e: any) { toast.error(e.message) } finally { setBusy(null) }
  }

  const toggleRow = (
    kind: 'ai' | 'marketing', on: boolean, icon: React.ReactNode, title: string, desc: string,
  ) => (
    <div className="flex items-start justify-between gap-3 py-3 border-b last:border-0">
      <div className="flex gap-3">
        <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">{icon}</div>
        <div>
          <p className="text-sm font-medium">{title} <Badge variant={on ? 'default' : 'secondary'} className="ml-1">{on ? 'Allowed' : 'Off'}</Badge></p>
          <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
        </div>
      </div>
      <Button size="sm" variant={on ? 'outline' : 'default'} disabled={busy === kind}
        onClick={() => toggle(kind, !on)}>
        {on ? 'Withdraw' : 'Allow'}
      </Button>
    </div>
  )

  return (
    <Card>
      <CardContent className="p-4 space-y-1">
        <h2 className="text-base font-semibold">Your privacy rights (DPDP)</h2>
        {toggleRow('ai', aiOn, <Bot className="h-4 w-4" />, 'AI processing',
          'Allow AI to read your prescription / voice / medicine search. Needed for AI features. Withdraw anytime.')}
        {toggleRow('marketing', marketingOn, <Megaphone className="h-4 w-4" />, 'Offers & marketing',
          'Promotional messages only. Order and care updates always come, consent or not.')}

        <div className="flex flex-wrap gap-2 pt-3">
          <Button size="sm" variant="outline" onClick={exportData}>
            <Download className="h-4 w-4 mr-1" /> Download my data (JSON)
          </Button>
          <Button size="sm" variant="outline" disabled={busy === 'erasure'} onClick={requestErasure}>
            <Trash2 className="h-4 w-4 mr-1" /> Request data deletion
          </Button>
        </div>

        <div className="pt-4 space-y-2">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <MessageSquareWarning className="h-4 w-4" /> Grievance
          </h3>
          {officer?.configured
            ? <p className="text-xs text-muted-foreground">Grievance officer: {officer.name} · {officer.email}{officer.phone ? ` · ${officer.phone}` : ''}</p>
            : <p className="text-xs text-muted-foreground">Grievance officer contact will be published here.</p>}
          <div className="grid gap-2">
            <Label htmlFor="grievance-subject">Subject</Label>
            <Input id="grievance-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            <Label htmlFor="grievance-desc">Description</Label>
            <Input id="grievance-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
            <Button size="sm" className="justify-self-start" disabled={busy === 'grievance'} onClick={submitGrievance}>
              Submit grievance
            </Button>
          </div>
          {grievances.map((g) => (
            <p key={g.id} className="text-xs text-muted-foreground">
              {g.subject} — <Badge variant="secondary">{g.status}</Badge> resolve by {new Date(g.resolveBy).toLocaleDateString()}
            </p>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
