'use client'

// Admin experiment registry (180-day Partition D).
// Integrator: mount in admin views + wire labels through useT with the
// keys proposed in parts/D/i18n-keys.json (dicts are shared files).
// Guardrail reminder is shown in-UI: safety/Rx/consent/auth/pricing
// surfaces are blocklisted server-side and cannot be created here.

import * as React from 'react'
import { api } from '@/lib/api-client'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { useT } from '@/components/app/common/use-t'
import { Eyebrow } from '@/components/design/eyebrow'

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
  const [items, setItems] = React.useState<ExperimentRow[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [form, setForm] = React.useState({ key: '', surface: '', rolloutPercent: '10' })

  const load = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: ExperimentRow[] }>('/experiments')
      setItems(data.items ?? [])
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'admin4.experiments.failedToLoadExperiments')
    }
  }, [])

  React.useEffect(() => {
    void load()
  }, [load])

  async function create() {
    try {
      await api.post('/experiments', {
        key: form.key.trim(),
        surface: form.surface.trim(),
        status: 'DRAFT',
        rolloutPercent: Number(form.rolloutPercent) || 0,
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
      toast.error(e instanceof Error ? e.message : t('admin4.experiments.createFailed'))
    }
  }

  async function patch(key: string, body: Record<string, unknown>) {
    try {
      await api.patch('/experiments', { key, ...body })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('admin4.experiments.updateFailed'))
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4">
        <div>
          <Eyebrow>{t('admin4.experiments.eyebrow')}</Eyebrow>
          <h2 className="mt-1 flex flex-wrap items-baseline gap-x-3 text-2xl font-bold tracking-tight text-sw-forest">{t('admin4.experiments.title')} <span className="text-3xl font-bold tabular-nums tracking-tight">{items.length}</span><span className="text-base font-normal text-sw-muted">{t('admin4.experiments.queueLabel')}</span></h2>
          <p className="mt-1 max-w-3xl text-base leading-relaxed text-sw-muted">
            {t('admin.experiments.guardrail')}
          </p>
        </div>
        {error ? <p className="text-base text-destructive">{t(error)}</p> : null}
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
            <div key={x.key} className="flex flex-wrap items-center gap-2 rounded-[1.25rem] border border-sw-hairline bg-sw-card p-4">
              <span className="min-w-0 break-all font-mono text-base font-bold text-sw-forest">{x.key}</span>
              <Badge variant="outline" className="bg-sw-sage text-sw-forest">{x.surface}</Badge>
              <Badge variant={x.killed ? 'destructive' : 'secondary'}>{x.killed ? t('adminv2.experiments.killed') : (t(`adm.status.${x.status}`) || x.status)}</Badge>
              <span className="text-base tabular-nums text-sw-muted">{t('admin4.experiments.rolloutPct', { n: x.rolloutPercent })}</span>
              <span className="ms-auto flex flex-wrap gap-2">
                {x.status !== 'RUNNING' ? (
                  <Button size="sm" variant="outline" className="min-h-12" onClick={() => patch(x.key, { status: 'RUNNING', killed: false })}>{t('admin.experiments.start')}</Button>
                ) : (
                  <Button size="sm" variant="outline" className="min-h-12" onClick={() => patch(x.key, { status: 'PAUSED' })}>{t('admin.experiments.pause')}</Button>
                )}
                <Button size="sm" variant="destructive" className="min-h-12" onClick={() => patch(x.key, { killed: true })}>{t('admin.experiments.killSwitch')}</Button>
              </span>
            </div>
          ))}
          {items.length === 0 && !error ? (
            <p className="flex min-h-12 items-center rounded-full bg-sw-sage px-4 text-base font-medium text-sw-forest">{t('admin.experiments.empty')}</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
