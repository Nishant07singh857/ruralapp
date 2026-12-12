'use client'

// Delivery cold-chain handover (180-day Partition B): the assigned
// partner records HANDOVER temperature + photo at the patient's door.
// Shows the server-computed evidence-chain state; an excursion reading
// is recorded honestly and quarantines the parcel server-side.

import * as React from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Thermometer, Camera, Loader2 } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'
import { toast } from 'sonner'

interface ChainState {
  required: boolean
  badge: boolean
  complete: boolean
  missingCheckpoints: string[]
  quarantineStatus: string | null
  range: { minC: number; maxC: number } | null
}

export function DeliveryColdChain({ orderId }: { orderId: string }) {
  const t = useT()
  const [chain, setChain] = React.useState<ChainState | null>(null)
  const [tempC, setTempC] = React.useState('')
  const [photo, setPhoto] = React.useState<File | null>(null)
  const [busy, setBusy] = React.useState(false)

  const load = React.useCallback(async () => {
    try {
      setChain(await api.get<ChainState>(`/cold-chain/orders/${orderId}`))
    } catch {
      setChain(null)
    }
  }, [orderId])

  React.useEffect(() => { load() }, [load])

  // Not a cold-chain order (or state unavailable): render nothing rather
  // than implying a cold-chain claim.
  if (!chain?.required) return null

  const submit = async () => {
    const temp = Number(tempC)
    if (!Number.isFinite(temp)) return toast.error(t('coldChain.tempInvalid'))
    if (!photo) return toast.error(t('coldChain.photoRequired'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('checkpoint', 'HANDOVER')
      form.append('tempC', String(temp))
      form.append('source', 'MANUAL')
      form.append('file', photo)
      const res = await fetch(`/api/v1/cold-chain/orders/${orderId}/evidence`, {
        method: 'POST', body: form, credentials: 'same-origin',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) throw new Error(json?.error?.message || 'Upload failed')
      if (json.data?.excursion) toast.error(t('coldChain.excursionQuarantined'))
      else toast.success(t('coldChain.handoverLogged'))
      setTempC('')
      setPhoto(null)
      load()
    } catch (e: any) {
      toast.error(e.message || t('common.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Thermometer className="h-5 w-5" /> {t('coldChain.handoverTitle')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {chain.range && (
          <p className="text-sm text-muted-foreground">
            {t('coldChain.rangeHint', { min: chain.range.minC, max: chain.range.maxC })}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {chain.badge
            ? <Badge>{t('coldChain.badgeVerified')}</Badge>
            : <Badge variant="outline">{t('coldChain.evidenceIncomplete')}</Badge>}
          {chain.quarantineStatus === 'QUARANTINED' && (
            <Badge variant="destructive">{t('coldChain.quarantined')}</Badge>
          )}
        </div>
        {chain.missingCheckpoints.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('coldChain.missingCheckpoints', { list: chain.missingCheckpoints.join(', ') })}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="cc-handover-temp">{t('coldChain.temperatureC')}</Label>
            <Input id="cc-handover-temp" inputMode="decimal" value={tempC}
              onChange={(e) => setTempC(e.target.value)} placeholder="5.0" className="min-h-12" />
          </div>
          <div>
            <Label htmlFor="cc-handover-photo">
              <Camera className="mr-1 inline h-4 w-4" />{t('coldChain.photoRequiredLabel')}
            </Label>
            <Input id="cc-handover-photo" type="file" accept="image/*" capture="environment" className="min-h-12"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </div>
        </div>
        <Button onClick={submit} disabled={busy} className="min-h-12 w-full">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Thermometer className="h-4 w-4" />}
          {t('coldChain.logHandover')}
        </Button>
      </CardContent>
    </Card>
  )
}
