'use client'

import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Loader2, AlertCircle, WifiOff, RefreshCw, Inbox } from 'lucide-react'
import { formatINR } from '@/lib/money'
import { paiseOfOrNull, type PaiseLike } from '@/lib/api-client'
import { useT } from './use-t'

// ---------------- Status badges ----------------

const STATUS_COLORS: Record<string, string> = {
  // Order
  REQUESTED: 'bg-secondary text-warning border-border',
  PHARMACY_RESPONDED: 'bg-secondary text-warning border-border',
  PRESCRIPTION_VERIFICATION: 'bg-secondary text-secondary-foreground border-border',
  CONFIRMED: 'bg-secondary text-info border-border',
  PREPARING: 'bg-secondary text-info border-border',
  READY_FOR_PICKUP: 'bg-secondary text-success border-border',
  OUT_FOR_DELIVERY: 'bg-secondary text-success border-border',
  DELIVERED: 'bg-secondary text-success border-border',
  CANCELLED: 'bg-muted text-muted-foreground border-border',
  REJECTED: 'bg-destructive/10 text-destructive border-destructive/40',
  FAILED: 'bg-destructive/10 text-destructive border-destructive/40',
  REFUNDED: 'bg-secondary text-secondary-foreground border-border',
  EXPIRED: 'bg-muted text-muted-foreground border-border',
  // Prescription
  UPLOADED: 'bg-secondary text-warning border-border',
  VERIFIED: 'bg-secondary text-success border-border',
  // Request
  OPEN: 'bg-secondary text-warning border-border',
  RESPONDED: 'bg-secondary text-info border-border',
  SELECTED: 'bg-secondary text-success border-border',
  // Payment
  PENDING: 'bg-secondary text-warning border-border',
  SUCCESS: 'bg-secondary text-success border-border',
  PAID: 'bg-secondary text-success border-border',
  // Verification
  APPROVED: 'bg-secondary text-success border-border',
  PENDING_VERIFICATION: 'bg-secondary text-warning border-border',
  // Availability
  AVAILABLE: 'bg-secondary text-success border-border',
  LIMITED: 'bg-secondary text-warning border-border',
  OUT_OF_STOCK: 'bg-destructive/10 text-destructive border-destructive/40',
  CAN_SOURCE: 'bg-secondary text-info border-border',
  PARTIALLY_AVAILABLE: 'bg-secondary text-warning border-border',
  NOT_AVAILABLE: 'bg-destructive/10 text-destructive border-destructive/40',
  // Lab order
  BOOKED: 'bg-secondary text-warning border-border',
  SAMPLE_COLLECTED: 'bg-secondary text-success border-border',
  PROCESSING: 'bg-secondary text-info border-border',
  REPORT_READY: 'bg-secondary text-success border-border',
  // Appointment
  SCHEDULED: 'bg-secondary text-warning border-border',
  IN_PROGRESS: 'bg-secondary text-success border-border',
  COMPLETED: 'bg-secondary text-success border-border',
  NO_SHOW: 'bg-destructive/10 text-destructive border-destructive/40',
  // Schedule H/H1 gate (Order.gateStatus) + licence verification
  NOT_REQUIRED: 'bg-muted text-muted-foreground border-border',
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = STATUS_COLORS[status] || 'bg-muted text-muted-foreground border-border'
  return (
    <Badge variant="outline" className={`${cls} rounded-full text-[13px] font-semibold`}>
      {label || status.replace(/_/g, ' ')}
    </Badge>
  )
}

const AVAILABILITY_DOT: Record<string, string> = {
  AVAILABLE: 'bg-success',
  LIMITED: 'bg-warning',
  OUT_OF_STOCK: 'bg-destructive',
  CAN_SOURCE: 'bg-info',
  PARTIALLY_AVAILABLE: 'bg-warning',
  NOT_AVAILABLE: 'bg-destructive',
}

export function AvailabilityPill({ status, t }: { status: string; t: (k: string) => string }) {
  const dot = AVAILABILITY_DOT[status] || 'bg-muted-foreground'
  const label = status === 'AVAILABLE' ? t('med.available') :
                status === 'LIMITED' ? t('med.limited') :
                status === 'OUT_OF_STOCK' ? t('med.outOfStock') :
                status === 'CAN_SOURCE' ? t('med.canSource') :
                status.replace(/_/g, ' ')
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-sm font-medium text-card-foreground">
      <span className={`status-dot ${dot}`} aria-hidden />
      {label}
    </span>
  )
}

// ---------------- Loading / Empty / Error / Offline ----------------

export function LoadingState({ message = 'Loading…' }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2" role="status" aria-live="polite">
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
      <p className="text-base">{message}</p>
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, message, actionLabel, onAction }: {
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center gap-2">
      <div className="aangan-dots rounded-full border border-sw-hairline bg-sw-mint p-5 text-sw-forest">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <h3 className="text-xl font-semibold">{title}</h3>
      {message && <p className="max-w-sm text-base text-muted-foreground">{message}</p>}
      {actionLabel && onAction && (
        <Button size="sm" onClick={onAction} className="mt-2 min-h-12 rounded-full px-5">{actionLabel}</Button>
      )}
    </div>
  )
}

export function ErrorState({ message, onRetry, title }: {
  message?: string
  title?: string
  onRetry?: () => void
}) {
  const t = useT()
  return (
    <Alert variant="destructive" className="my-3 rounded-[20px]">
      <AlertCircle className="h-4 w-4" aria-hidden />
      <AlertTitle>{title || t('common.error')}</AlertTitle>
      <AlertDescription className="flex items-center justify-between gap-2">
        <span>{message || t('common.retry')}</span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} className="min-h-12 shrink-0 rounded-full px-4">
            <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden />
            {t('common.retry')}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function OfflineBanner({ visible }: { visible: boolean }) {
  const t = useT()
  if (!visible) return null
  return (
    <div role="status" className="flex items-center gap-2 border-b border-sw-lime bg-sw-mint px-4 py-3 text-base font-semibold text-sw-forest">
      <WifiOff className="h-4 w-4" aria-hidden />
      {t('offline.message')}
    </div>
  )
}

// ---------------- Skeletons ----------------

export function MedicineCardSkeleton() {
  return (
    <div aria-hidden className="parcha p-5 space-y-3">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-8 w-full" />
    </div>
  )
}

export function OrderCardSkeleton() {
  return (
    <div aria-hidden className="parcha p-5 space-y-3">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-8 w-full" />
    </div>
  )
}

// ---------------- Freshness timestamp ----------------

export function Freshness({ updatedAt }: { updatedAt: string | Date }) {
  const date = typeof updatedAt === 'string' ? new Date(updatedAt) : updatedAt
  const diffMs = Date.now() - date.getTime()
  const mins = Math.floor(diffMs / 60000)
  const hours = Math.floor(mins / 60)
  const days = Math.floor(hours / 24)
  let label: string
  if (mins < 1) label = 'just now'
  else if (mins < 60) label = `${mins} min ago`
  else if (hours < 24) label = `${hours} hr ago`
  else label = `${days} day${days > 1 ? 's' : ''} ago`
  return <span className="text-[13px] text-muted-foreground" title={date.toLocaleString()}>Updated {label}</span>
}

// ---------------- Currency ----------------

/**
 * Money display. `amount` is integer PAISE (the API/DB unit everywhere);
 * string/bigint are accepted because BigInt serialization may change.
 * Never pass rupees here — convert human rupee input with toPaise() first.
 */
export function Currency({ amount }: { amount: PaiseLike }) {
  const paise = paiseOfOrNull(amount)
  if (paise == null) return <span>—</span>
  return <span>{formatINR(paise)}</span>
}
