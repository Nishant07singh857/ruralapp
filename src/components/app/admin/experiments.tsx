'use client'

// Admin experiment registry (180-day Partition D).
// Integrator: mount in admin views + wire labels through useT with the
// keys proposed in parts/D/i18n-keys.json (dicts are shared files).
// Guardrail reminder is shown in-UI: safety/Rx/consent/auth/pricing
// surfaces are blocklisted server-side and cannot be created here.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { useConfirm } from '@/components/app/common/confirm-dialog'
import { BarRow } from './shared'
import { SectionCard } from '@/components/design/section-card'
import { EmptyArt } from '@/components/design/empty-art'
import { FlaskConical } from 'lucide-react'
import { friendlyError } from '@/lib/friendly-error'
import { parseIntInRange } from '@/components/app/common/validate'

interface ExperimentRow {
  key: string
  surface: string
  status: string
  rolloutPercent: number
  killed: boolean
  variants: string
}

export function AdminExperiments() {
  const t = useT()
  const { confirm, confirmDialog } = useConfirm()
  const [items, setItems] = React.useState<ExperimentRow[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [form, setForm] = React.useState({ key: '', surface: '', rolloutPercent: '10' })

  const load = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: ExperimentRow[] }>('/experiments')
      setItems(data.items ?? [])
      setError(null)
    } catch (e) {
      setError(friendlyError(e, t('admin4.experiments.failedToLoadExperiments')))
    }
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  async function create() {
    const rollout = parseIntInRange(form.rolloutPercent, 0, 100)
    if (!form.key.trim() || !form.surface.trim() || rollout == null) {
      toast.error(t('common.error')); return
    }
    try {
      await api.post('/experiments', {
        key: form.key.trim(),
        surface: form.surface.trim(),
        status: 'DRAFT',
        rolloutPercent: parseIntInRange(form.rolloutPercent, 0, 100) ?? 0,
        variants: [
          { key: 'control', weight: 1 },
          { key: 'treatment', weight: 1 },
        ],
        tags: [],
      })
      toast.success(t('admin4.experiments.experimentCreatedAsDRAFT'))
      setForm({ key: '', surface: '', rolloutPercent: '10' })
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.experiments.createFailed')))
    }
  }

  async function patch(key: string, body: Record<string, unknown>) {
    try {
      await api.patch('/experiments', { key, ...body })
      await load()
    } catch (e) {
      toast.error(friendlyError(e, t('admin4.experiments.updateFailed')))
    }
  }

  return (
    <SectionCard
      eyebrow={t('admin4.experiments.eyebrow')}
      title={(
        <span className="inline-flex items-center gap-2.5">
          <FlaskConical className="size-6 shrink-0 text-sw-olive" aria-hidden />
          {t('admin4.experiments.title')}
        </span>
      )}
      action={(
        <span className="rounded-full bg-sw-forest px-3.5 py-1.5 text-base font-bold tabular-nums text-sw-lime">
          {items.filter((x) => x.status === 'RUNNING' && !x.killed).length} {t('admin6.experiments.runningLabel')}
        </span>
      )}
    >
      {confirmDialog}
      <div className="space-y-4">
        <p className="max-w-3xl text-base leading-relaxed text-sw-muted">
          {t('admin.experiments.guardrail')}
        </p>
        {error ? <p role="alert" className="text-base font-bold text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Input
            placeholder={t('admin4.experiments.keySnakeCase')}
            aria-label={t('admin4.experiments.keySnakeCase')}
            value={form.key}
            onChange={(e) => setForm({ ...form, key: e.target.value })}
            className="min-w-0 flex-1 basis-52 font-mono text-base"
          />
          <Input
            placeholder={t('admin4.experiments.surfaceEGHomeBanner')}
            aria-label={t('admin4.experiments.surfaceEGHomeBanner')}
            value={form.surface}
            onChange={(e) => setForm({ ...form, surface: e.target.value })}
            className="min-w-0 flex-1 basis-52 text-base"
          />
          <Input
            placeholder={t('admin4.experiments.rollout')}
            aria-label={t('admin4.experiments.rollout')}
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            value={form.rolloutPercent}
            onChange={(e) => setForm({ ...form, rolloutPercent: e.target.value })}
            className="w-28 shrink-0 text-base tabular-nums"
          />
          <Button arrowChip onClick={create} disabled={!form.key || !form.surface} className="min-h-12">{t('admin.experiments.createDraft')}</Button>
        </div>
        <div className="space-y-2">
          {items.map((x) => (
            <div key={x.key} className="flex flex-wrap items-center gap-2 rounded-card border border-sw-hairline bg-sw-card p-4">
              <span className="min-w-0 break-all font-mono text-base font-bold text-sw-forest">{x.key}</span>
              <Badge variant="outline" className="bg-sw-sage text-sw-forest">{x.surface}</Badge>
              <Badge variant={x.killed ? 'destructive' : 'secondary'}>{x.killed ? t('adminv2.experiments.killed') : (t(`adm.status.${x.status}`) || x.status)}</Badge>
              <span className="min-w-44 flex-1 basis-44">
                <BarRow label={t('admin6.experiments.rolloutLabel')} value={t('admin4.experiments.rolloutPct', { n: x.rolloutPercent })} pct={x.rolloutPercent} tone={x.killed ? 'danger' : x.status === 'RUNNING' ? 'forest' : 'olive'} />
              </span>
              <span className="ms-auto flex flex-wrap gap-2">
                {x.status !== 'RUNNING' ? (
                  <Button size="sm" variant="outline" className="min-h-12" onClick={() => patch(x.key, { status: 'RUNNING', killed: false })}>{t('admin.experiments.start')}</Button>
                ) : (
                  <Button size="sm" variant="outline" className="min-h-12" onClick={() => patch(x.key, { status: 'PAUSED' })}>{t('admin.experiments.pause')}</Button>
                )}
                <Button size="sm" variant="destructive" className="min-h-12" onClick={async () => { if (await confirm(`${x.key} — ${t('admin.experiments.killSwitch')}?`, { destructive: true })) void patch(x.key, { killed: true }) }}>{t('admin.experiments.killSwitch')}</Button>
              </span>
            </div>
          ))}
          {items.length === 0 && !error ? (
            <EmptyArt kind="chart" title={t('admin.experiments.empty')} sub={t('admin6.experiments.emptySub')} />
          ) : null}
        </div>
      </div>
    </SectionCard>
  )
}
