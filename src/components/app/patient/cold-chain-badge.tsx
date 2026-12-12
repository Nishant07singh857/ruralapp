'use client'

// Patient cold-chain badge (180-day Partition B). The badge renders ONLY
// when the server-computed evidence chain is complete and clean
// (badge:true from GET /cold-chain/orders/[id]). Required-but-incomplete
// shows a muted honest state; not-required or unavailable shows nothing.
// This component never infers a claim from medicine names or flags.

import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Snowflake } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { api } from '@/lib/api-client'

interface ChainState {
  required: boolean
  badge: boolean
  complete: boolean
  range: { minC: number; maxC: number } | null
}

export function ColdChainBadge({ orderId }: { orderId: string }) {
  const t = useT()
  const [chain, setChain] = React.useState<ChainState | null>(null)

  React.useEffect(() => {
    let cancelled = false
    api.get<ChainState>(`/cold-chain/orders/${orderId}`)
      .then((data) => { if (!cancelled) setChain(data) })
      .catch(() => { if (!cancelled) setChain(null) })
    return () => { cancelled = true }
  }, [orderId])

  if (!chain?.required) return null
  if (chain.badge) {
    return (
      <Badge className="gap-1">
        <Snowflake className="h-3.5 w-3.5" />
        {chain.range
          ? t('coldChain.badgeVerifiedRange', { min: chain.range.minC, max: chain.range.maxC })
          : t('coldChain.badgeVerified')}
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="gap-1 text-muted-foreground">
      <Snowflake className="h-3.5 w-3.5" />
      {t('coldChain.evidenceIncomplete')}
    </Badge>
  )
}
