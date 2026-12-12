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

interface ExperimentRow {
  key: string
  surface: string
  status: string
  rolloutPercent: number
  killed: boolean
  variants: string
}

export function AdminExperiments() {
  const [items, setItems] = React.useState<ExperimentRow[]>([])
  const [error, setError] = React.useState<string | null>(null)
  const [form, setForm] = React.useState({ key: '', surface: '', rolloutPercent: '10' })

  const load = React.useCallback(async () => {
    try {
      const data = await api.get<{ items: ExperimentRow[] }>('/experiments')
      setItems(data.items ?? [])
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load experiments')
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
      toast.success('Experiment created as DRAFT')
      setForm({ key: '', surface: '', rolloutPercent: '10' })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Create failed')
    }
  }

  async function patch(key: string, body: Record<string, unknown>) {
    try {
      await api.patch('/experiments', { key, ...body })
      await load()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Update failed')
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div>
          <h2 className="text-lg font-semibold">Experiments &amp; feature flags</h2>
          <p className="text-sm text-muted-foreground">
            Safety gates, Schedule-drug pricing, Rx/consent/auth flows are blocklisted and can
            never be experimented on. Kill switch returns everyone to control instantly.
          </p>
        </div>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Input
            placeholder="key (snake_case)"
            value={form.key}
            onChange={(e) => setForm({ ...form, key: e.target.value })}
            className="w-56"
          />
          <Input
            placeholder="surface (e.g. home_banner)"
            value={form.surface}
            onChange={(e) => setForm({ ...form, surface: e.target.value })}
            className="w-56"
          />
          <Input
            placeholder="rollout %"
            type="number"
            min={0}
            max={100}
            value={form.rolloutPercent}
            onChange={(e) => setForm({ ...form, rolloutPercent: e.target.value })}
            className="w-28"
          />
          <Button onClick={create} disabled={!form.key || !form.surface}>
            Create draft
          </Button>
        </div>
        <div className="space-y-2">
          {items.map((x) => (
            <div key={x.key} className="flex flex-wrap items-center gap-2 rounded border p-3">
              <span className="font-mono text-sm">{x.key}</span>
              <Badge variant="outline">{x.surface}</Badge>
              <Badge>{x.killed ? 'KILLED' : x.status}</Badge>
              <span className="text-sm text-muted-foreground">{x.rolloutPercent}% rollout</span>
              <span className="ml-auto flex gap-2">
                {x.status !== 'RUNNING' ? (
                  <Button size="sm" variant="outline" onClick={() => patch(x.key, { status: 'RUNNING', killed: false })}>
                    Start
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={() => patch(x.key, { status: 'PAUSED' })}>
                    Pause
                  </Button>
                )}
                <Button size="sm" variant="destructive" onClick={() => patch(x.key, { killed: true })}>
                  Kill switch
                </Button>
              </span>
            </div>
          ))}
          {items.length === 0 && !error ? (
            <p className="text-sm text-muted-foreground">No experiments yet.</p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}
