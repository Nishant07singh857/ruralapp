'use client'

import * as React from 'react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  AlertCircle, WifiOff, RefreshCw, Inbox,
  CheckCircle2, Clock, LoaderCircle, Truck, XCircle, Ban, HelpCircle,
} from 'lucide-react'
import { LoadingState as DesignLoadingState } from '@/components/design/states'
import { formatPaiseINR } from '@/lib/i18n'
import { useAppStore } from '@/store/app-store'
import { paiseOfOrNull, type PaiseLike } from '@/lib/api-client'
import { useT } from './use-t'
import { fmtDateTime } from './format-date'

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
  // Payment — pending is amber (warning token), never lime
  PENDING: 'bg-warning/15 text-warning border-warning/40',
  SUCCESS: 'bg-secondary text-success border-border',
  PAID: 'bg-secondary text-success border-border',
  // Verification
  APPROVED: 'bg-secondary text-success border-border',
  PENDING_VERIFICATION: 'bg-warning/15 text-warning border-warning/40',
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

/**
 * Status -> existing i18n label key. The badge always speaks the user's
 * language: a raw English enum (or an unresolved key passed as `label`)
 * must never reach the screen. Unknown statuses fall back to a neutral
 * translated word, not the enum.
 */
const STATUS_LABEL_KEYS: Record<string, string> = {
  REQUESTED: 'order.status.REQUESTED',
  PHARMACY_RESPONDED: 'order.status.PHARMACY_RESPONDED',
  PRESCRIPTION_VERIFICATION: 'order.status.PRESCRIPTION_VERIFICATION',
  CONFIRMED: 'order.status.CONFIRMED',
  PREPARING: 'order.status.PREPARING',
  READY_FOR_PICKUP: 'order.status.READY_FOR_PICKUP',
  OUT_FOR_DELIVERY: 'order.status.OUT_FOR_DELIVERY',
  DELIVERED: 'order.status.DELIVERED',
  CANCELLED: 'order.status.CANCELLED',
  REJECTED: 'order.status.REJECTED',
  FAILED: 'order.status.FAILED',
  REFUNDED: 'order.payment.REFUNDED',
  EXPIRED: 'req.status.EXPIRED',
  UPLOADED: 'rx.status.UPLOADED',
  VERIFIED: 'rx.status.VERIFIED',
  OPEN: 'req.status.OPEN',
  RESPONDED: 'req.status.RESPONDED',
  SELECTED: 'req.status.SELECTED',
  PENDING: 'order.payment.PENDING',
  SUCCESS: 'order.payment.SUCCESS',
  PAID: 'order.payment.SUCCESS',
  APPROVED: 'lic.status.APPROVED',
  PENDING_VERIFICATION: 'lic.status.PENDING',
  AVAILABLE: 'med.available',
  LIMITED: 'med.limited',
  OUT_OF_STOCK: 'med.outOfStock',
  CAN_SOURCE: 'med.canSource',
  PARTIALLY_AVAILABLE: 'phdash.partial',
  NOT_AVAILABLE: 'pat.notAvailable',
  BOOKED: 'lab.status.BOOKED',
  SAMPLE_COLLECTED: 'lab.status.SAMPLE_COLLECTED',
  PROCESSING: 'lab.status.PROCESSING',
  REPORT_READY: 'lab.status.REPORT_READY',
  SCHEDULED: 'appt.status.SCHEDULED',
  IN_PROGRESS: 'appt.status.IN_PROGRESS',
  COMPLETED: 'appt.status.COMPLETED',
  NO_SHOW: 'appt.status.NO_SHOW',
  NOT_REQUIRED: 'gate.NOT_REQUIRED',
  ASSIGNED: 'delivery.status.ASSIGNED',
  ACCEPTED: 'delivery.status.ACCEPTED',
  AT_PHARMACY: 'delivery.status.AT_PHARMACY',
  PICKED_UP: 'delivery.status.PICKED_UP',
  IN_TRANSIT: 'delivery.status.IN_TRANSIT',
  ARRIVED: 'delivery.status.ARRIVED',
  RESOLVED: 'support.status.RESOLVED',
  CLOSED: 'support.status.CLOSED',
  ACTIVE: 'sub.status.ACTIVE',
  PAST_DUE: 'sub.status.PAST_DUE',
  REGISTERED: 'ref.status.REGISTERED',
  ELIGIBLE: 'ref.status.ELIGIBLE',
  REWARDED: 'ref.status.REWARDED',
}

/** Meaning is carried by colour + icon + word together, never colour alone. */
const STATUS_ICON_NODES = {
  done: <CheckCircle2 aria-hidden className="size-4 shrink-0" />,
  transit: <Truck aria-hidden className="size-4 shrink-0" />,
  working: <LoaderCircle aria-hidden className="size-4 shrink-0" />,
  failed: <XCircle aria-hidden className="size-4 shrink-0" />,
  closed: <Ban aria-hidden className="size-4 shrink-0" />,
  waiting: <Clock aria-hidden className="size-4 shrink-0" />,
  unknown: <HelpCircle aria-hidden className="size-4 shrink-0" />,
} as const

function statusIconNode(status: string) {
  if (['DELIVERED', 'COMPLETED', 'VERIFIED', 'APPROVED', 'SUCCESS', 'PAID', 'SELECTED', 'REPORT_READY', 'READY_FOR_PICKUP', 'RESOLVED', 'REWARDED', 'AVAILABLE'].includes(status)) return STATUS_ICON_NODES.done
  if (['OUT_FOR_DELIVERY', 'IN_TRANSIT', 'PICKED_UP', 'ARRIVED', 'AT_PHARMACY'].includes(status)) return STATUS_ICON_NODES.transit
  if (['PREPARING', 'PROCESSING', 'IN_PROGRESS', 'SAMPLE_COLLECTED'].includes(status)) return STATUS_ICON_NODES.working
  if (['REJECTED', 'FAILED', 'NO_SHOW', 'OUT_OF_STOCK', 'NOT_AVAILABLE', 'PAST_DUE'].includes(status)) return STATUS_ICON_NODES.failed
  if (['CANCELLED', 'EXPIRED', 'CLOSED', 'NOT_REQUIRED'].includes(status)) return STATUS_ICON_NODES.closed
  if (['PENDING', 'PENDING_VERIFICATION', 'REQUESTED', 'UPLOADED', 'OPEN', 'BOOKED', 'SCHEDULED', 'CONFIRMED', 'ASSIGNED', 'ACCEPTED', 'LIMITED', 'PARTIALLY_AVAILABLE', 'PRESCRIPTION_VERIFICATION', 'PHARMACY_RESPONDED', 'RESPONDED', 'CAN_SOURCE', 'REFUNDED', 'ACTIVE', 'REGISTERED', 'ELIGIBLE'].includes(status)) return STATUS_ICON_NODES.waiting
  return STATUS_ICON_NODES.unknown
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const t = useT()
  const cls = STATUS_COLORS[status] || 'bg-muted text-muted-foreground border-border'
  // A caller-supplied label wins only when it is real translated text —
  // not the raw enum and not an unresolved i18n key (translate() returns
  // the key itself when missing, e.g. "order.status.FOO").
  const callerLabel =
    label && label !== status && !/^[a-z][\w-]*(\.[\w-]+)+$/.test(label) ? label : null
  const key = STATUS_LABEL_KEYS[status]
  const mapped = key ? t(key) : null
  const text = callerLabel || (mapped && mapped !== key ? mapped : t('pro3.doc.common.unknown'))
  return (
    <Badge variant="outline" className={`${cls} sw-tabular gap-1.5 rounded-full px-2.5 py-1 text-sm font-bold leading-tight`}>
      {statusIconNode(status)}
      <span className="[overflow-wrap:anywhere]">{text}</span>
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
                status === 'PARTIALLY_AVAILABLE' ? t('phdash.partial') :
                status === 'NOT_AVAILABLE' ? t('pat.notAvailable') :
                t('pro3.doc.common.unknown')
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-semibold leading-tight text-card-foreground">
      <span className={`status-dot ${dot} ${status === 'AVAILABLE' ? 'sw-dot-pulse' : ''}`} aria-hidden />
      {label}
    </span>
  )
}

// ---------------- Loading / Empty / Error / Offline ----------------

export function LoadingState({ message = 'Loading…' }: { message?: string }) {
  // Idle state is a content-shaped skeleton, never a page-level spinner.
  return <DesignLoadingState label={message} rows={3} className="py-4" />
}

export function EmptyState({ icon: Icon = Inbox, title, message, actionLabel, onAction }: {
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  title: string
  message?: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="sw-fade-up relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-sheet border border-sw-hairline bg-[linear-gradient(165deg,var(--card),var(--muted))] px-6 py-12 text-center">
      <span aria-hidden className="pointer-events-none absolute -top-14 start-1/2 size-44 -translate-x-1/2 rounded-full bg-sw-mint/80 rtl:translate-x-1/2" />
      <div className="sw-float relative flex size-16 items-center justify-center rounded-full bg-white text-sw-forest ring-4 ring-sw-mint">
        <Icon className="h-7 w-7" aria-hidden />
      </div>
      <h3 className="relative max-w-md text-xl font-semibold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere]">{title}</h3>
      {message && <p className="relative max-w-sm text-base leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{message}</p>}
      {actionLabel && onAction && (
        <Button size="sm" onClick={onAction} className="sw-press relative mt-3 min-h-12 rounded-full px-6">{actionLabel}</Button>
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
    <Alert variant="destructive" className="sw-fade-up my-3 rounded-sheet border-destructive/30 bg-[linear-gradient(165deg,var(--card),var(--danger-bg))] px-5 py-4">
      <AlertCircle className="h-5 w-5" aria-hidden />
      <AlertTitle className="leading-snug">{title || t('common.error')}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 leading-relaxed [overflow-wrap:anywhere]">{message || t('common.retry')}</span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry} className="sw-press min-h-12 shrink-0 rounded-full px-5">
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
    <div role="status" className="sw-fade-up flex items-center gap-2.5 border-b border-sw-lime bg-sw-mint px-4 py-2.5 text-base font-semibold leading-snug text-sw-forest">
      <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/70">
        <WifiOff className="h-4 w-4" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{t('offline.message')}</span>
    </div>
  )
}

// ---------------- Skeletons ----------------

export function MedicineCardSkeleton() {
  return (
    <div aria-hidden className="parcha space-y-3 p-5">
      <div className="flex items-center gap-3.5">
        <Skeleton className="sw-skeleton size-12 shrink-0 rounded-card" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="sw-skeleton h-5 w-2/3 rounded-full" />
          <Skeleton className="sw-skeleton h-4 w-1/2 rounded-full" />
        </div>
        <Skeleton className="sw-skeleton h-8 w-16 shrink-0 rounded-full" />
      </div>
      <Skeleton className="sw-skeleton h-11 w-full rounded-full" />
    </div>
  )
}

export function OrderCardSkeleton() {
  return (
    <div aria-hidden className="parcha space-y-3 p-5">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="sw-skeleton h-5 w-1/3 rounded-full" />
        <Skeleton className="sw-skeleton h-7 w-20 shrink-0 rounded-full" />
      </div>
      <Skeleton className="sw-skeleton h-4 w-2/3 rounded-full" />
      <div className="flex items-center gap-2 pt-1">
        <Skeleton className="sw-skeleton size-8 shrink-0 rounded-full" />
        <Skeleton className="sw-skeleton h-1.5 flex-1 rounded-full" />
        <Skeleton className="sw-skeleton size-8 shrink-0 rounded-full" />
        <Skeleton className="sw-skeleton h-1.5 flex-1 rounded-full" />
        <Skeleton className="sw-skeleton size-8 shrink-0 rounded-full" />
      </div>
      <Skeleton className="sw-skeleton h-11 w-full rounded-full" />
    </div>
  )
}

// ---------------- Freshness timestamp ----------------

export function Freshness({ updatedAt }: { updatedAt: string | Date }) {
  const t = useT()
  const lang = useAppStore((s) => s.lang)
  const date = typeof updatedAt === 'string' ? new Date(updatedAt) : updatedAt
  const diffMs = Math.max(0, Date.now() - date.getTime())
  const mins = Math.floor(diffMs / 60000)
  const hours = Math.floor(mins / 60)
  const days = Math.floor(hours / 24)
  // Intl relative time speaks the UI language (Hindi: "5 मिनट पहले")
  // with correct pluralisation — never hardcoded English in panels.
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  const label =
    mins < 1 ? rtf.format(0, 'second')
    : mins < 60 ? rtf.format(-mins, 'minute')
    : hours < 24 ? rtf.format(-hours, 'hour')
    : rtf.format(-days, 'day')
  return (
    <span className="sw-tabular inline-flex items-center gap-1.5 text-sm leading-snug text-muted-foreground" title={fmtDateTime(date)}>
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-sw-olive" />
      {t('common.updatedRelative', { time: label })}
    </span>
  )
}

// ---------------- Currency ----------------

/**
 * Money display. `amount` is integer PAISE (the API/DB unit everywhere);
 * string/bigint are accepted because BigInt serialization may change.
 * Never pass rupees here — convert human rupee input with toPaise() first.
 */
export function Currency({ amount }: { amount: PaiseLike }) {
  const lang = useAppStore((s) => s.lang)
  const paise = paiseOfOrNull(amount)
  if (paise == null) return <span className="sw-tabular">—</span>
  // Intl currency in the UI language (audit D-7); same whole-rupee /
  // two-decimal display contract as formatINR. Display only.
  return <span className="sw-tabular">{formatPaiseINR(lang, paise)}</span>
}
