'use client'

import * as React from 'react'
import { ShieldCheck, ShieldAlert, Clock, XCircle } from 'lucide-react'
import { useT } from '@/components/app/common/use-t'
import { StatusBadge } from '@/components/app/common/states'

export type GateStatus = 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED'

/** Honest Schedule H/H1 gate banner for order detail (patient + pharmacy). */
export function GateStatusBanner({ gateStatus }: { gateStatus?: string | null }) {
  const t = useT()
  if (!gateStatus || gateStatus === 'NOT_REQUIRED') return null
  const config: Record<string, { icon: any; cls: string; noteKey: string }> = {
    PENDING: { icon: Clock, cls: 'border-border bg-secondary text-warning', noteKey: 'gate.pendingNote' },
    APPROVED: { icon: ShieldCheck, cls: 'border-border bg-secondary text-success', noteKey: 'gate.approvedNote' },
    REJECTED: { icon: XCircle, cls: 'border-destructive/40 bg-destructive/10 text-destructive', noteKey: 'gate.rejectedNote' },
  }
  const c = config[gateStatus] ?? { icon: ShieldAlert, cls: 'border-border bg-muted text-foreground', noteKey: 'gate.pendingNote' }
  const Icon = c.icon
  return (
    <div className={`flex items-start gap-3 rounded-[20px] border p-4 ${c.cls}`} role="status">
      <Icon className="h-5 w-5 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-base font-semibold">{t('gate.title')}</span>
          <StatusBadge status={gateStatus} label={t(`gate.${gateStatus}`)} />
        </div>
        <p className="mt-1 text-base">{t(c.noteKey)}</p>
      </div>
    </div>
  )
}
