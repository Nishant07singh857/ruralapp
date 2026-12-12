'use client'

import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Loader2, AlertCircle, WifiOff, RefreshCw, Inbox } from 'lucide-react'
import { formatINR } from '@/lib/money'
import { paiseOfOrNull, type PaiseLike } from '@/lib/api-client'

// ---------------- Status badges ----------------

const STATUS_COLORS: Record<string, string> = {
  // Order
  REQUESTED: 'bg-amber-100 text-amber-800 border-amber-200',
  PHARMACY_RESPONDED: 'bg-amber-100 text-amber-800 border-amber-200',
  PRESCRIPTION_VERIFICATION: 'bg-purple-100 text-purple-800 border-purple-200',
  CONFIRMED: 'bg-sky-100 text-sky-800 border-sky-200',
  PREPARING: 'bg-sky-100 text-sky-800 border-sky-200',
  READY_FOR_PICKUP: 'bg-teal-100 text-teal-800 border-teal-200',
  OUT_FOR_DELIVERY: 'bg-teal-100 text-teal-800 border-teal-200',
  DELIVERED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  CANCELLED: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
  FAILED: 'bg-rose-100 text-rose-800 border-rose-200',
  REFUNDED: 'bg-violet-100 text-violet-800 border-violet-200',
  EXPIRED: 'bg-zinc-100 text-zinc-700 border-zinc-200',
  // Prescription
  UPLOADED: 'bg-amber-100 text-amber-800 border-amber-200',
  VERIFIED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  // Request
  OPEN: 'bg-amber-100 text-amber-800 border-amber-200',
  RESPONDED: 'bg-sky-100 text-sky-800 border-sky-200',
  SELECTED: 'bg-teal-100 text-teal-800 border-teal-200',
  // Payment
  PENDING: 'bg-amber-100 text-amber-800 border-amber-200',
  SUCCESS: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PAID: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  // Verification
  APPROVED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  PENDING_VERIFICATION: 'bg-amber-100 text-amber-800 border-amber-200',
  // Availability
  AVAILABLE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  LIMITED: 'bg-amber-100 text-amber-800 border-amber-200',
  OUT_OF_STOCK: 'bg-rose-100 text-rose-800 border-rose-200',
  CAN_SOURCE: 'bg-sky-100 text-sky-800 border-sky-200',
  PARTIALLY_AVAILABLE: 'bg-amber-100 text-amber-800 border-amber-200',
  NOT_AVAILABLE: 'bg-rose-100 text-rose-800 border-rose-200',
  // Lab order
  BOOKED: 'bg-amber-100 text-amber-800 border-amber-200',
  SAMPLE_COLLECTED: 'bg-teal-100 text-teal-800 border-teal-200',
  PROCESSING: 'bg-sky-100 text-sky-800 border-sky-200',
  REPORT_READY: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  // Appointment
  SCHEDULED: 'bg-amber-100 text-amber-800 border-amber-200',
  IN_PROGRESS: 'bg-teal-100 text-teal-800 border-teal-200',
  COMPLETED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  NO_SHOW: 'bg-rose-100 text-rose-800 border-rose-200',
  // Schedule H/H1 gate (Order.gateStatus) + licence verification
  NOT_REQUIRED: 'bg-zinc-100 text-zinc-700 border-zinc-200',
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const cls = STATUS_COLORS[status] || 'bg-muted text-muted-foreground border-border'
  return (
    <Badge variant="outline" className={`${cls} font-medium`}>
      {label || status.replace(/_/g, ' ')}
    </Badge>
  )
}

const AVAILABILITY_DOT: Record<string, string> = {
  AVAILABLE: 'bg-emerald-500',
  LIMITED: 'bg-amber-500',
  OUT_OF_STOCK: 'bg-rose-500',
  CAN_SOURCE: 'bg-sky-500',
  PARTIALLY_AVAILABLE: 'bg-amber-500',
  NOT_AVAILABLE: 'bg-rose-500',
}

export function AvailabilityPill({ status, t }: { status: string; t: (k: string) => string }) {
  const dot = AVAILABILITY_DOT[status] || 'bg-muted-foreground'
  const label = status === 'AVAILABLE' ? t('med.available') :
                status === 'LIMITED' ? t('med.limited') :
                status === 'OUT_OF_STOCK' ? t('med.outOfStock') :
                status === 'CAN_SOURCE' ? t('med.canSource') :
                status.replace(/_/g, ' ')
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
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
      <p className="text-sm">{message}</p>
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
      <div className="rounded-full bg-muted p-3 text-muted-foreground">
        <Icon className="h-6 w-6" aria-hidden />
      </div>
      <h3 className="text-base font-semibold">{title}</h3>
      {message && <p className="text-sm text-muted-foreground max-w-sm">{message}</p>}
      {actionLabel && onAction && (
        <Button size="sm" onClick={onAction} className="mt-2 min-h-12 px-5">{actionLabel}</Button>
      )}
    </div>
  )
}

export function ErrorState({ message, onRetry, title = 'Something went wrong' }: {
  message?: string
  title?: string
  onRetry?: () => void
}) {
  return (
    <Alert variant="destructive" className="my-3">
      <AlertCircle className="h-4 w-4" aria-hidden />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex items-center justify-between gap-2">
        <span>{message || 'Please try again.'}</span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} className="min-h-12 px-4 shrink-0">
            <RefreshCw className="h-3.5 w-3.5 mr-1" aria-hidden />
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function OfflineBanner({ visible }: { visible: boolean }) {
  if (!visible) return null
  return (
    <div role="status" className="bg-amber-50 border-b border-amber-200 text-amber-900 text-sm py-2 px-4 flex items-center gap-2">
      <WifiOff className="h-4 w-4" aria-hidden />
      You appear to be offline. Some features may be unavailable.
    </div>
  )
}

// ---------------- Skeletons ----------------

export function MedicineCardSkeleton() {
  return (
    <div aria-hidden className="rounded-lg border bg-card p-4 space-y-2">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-8 w-full" />
    </div>
  )
}

export function OrderCardSkeleton() {
  return (
    <div aria-hidden className="rounded-lg border bg-card p-4 space-y-2">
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
  return <span className="text-xs text-muted-foreground" title={date.toLocaleString()}>Updated {label}</span>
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
