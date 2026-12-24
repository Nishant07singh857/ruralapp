// Shared panel primitives (audit A-27): ONE PageHead, StatusPill,
// SkeletonRows and RefreshPill for every signed-in panel. The panel
// forks (patient kit ScreenHead, pharmacy PanelHead, doctor PageHead,
// ASHA ScreenHead, doctor/lab/delivery StatusPill, pharmacy/admin/
// delivery SkeletonRows, ASHA SkeletonList) are thin wrappers over
// these, preserving their existing APIs and look. Heading sizes are
// rem (not px) so large-text mode scales them (audit A-01/A-21).
// Strings arrive translated via props — no i18n lookup here.

import * as React from "react"
import { RefreshCw } from "lucide-react"

import { cn } from "@/lib/utils"
import { Eyebrow } from "./eyebrow"

export const panelFocusRing =
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50"

/**
 * Editorial page head: ✦ eyebrow, display title with olive accent,
 * sub copy, action slot. Variants preserve each panel's prior scale:
 * - patient: 1.75/2.25rem, actions bottom-aligned, larger sub
 * - panel (pharmacy/doctor/lab/delivery): 1.75/2rem
 * - doctor: 1.75/2.125rem with the lime underline accent
 * - asha: no accent/actions, plain eyebrow, large sub (field use)
 */
export function PageHead({
  eyebrow,
  title,
  accent,
  sub,
  actions,
  children,
  variant = "panel",
  className,
}: {
  eyebrow?: React.ReactNode
  title: React.ReactNode
  accent?: React.ReactNode
  sub?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
  variant?: "patient" | "panel" | "doctor" | "asha"
  className?: string
}) {
  const actionSlot = actions ?? children
  const titleCls =
    variant === "patient"
      ? "mt-2 text-[1.75rem] leading-[1.15] sm:text-[2.25rem]"
      : variant === "doctor"
        ? "mt-2 text-[1.75rem] leading-[1.15] sm:text-[2.125rem]"
        : variant === "asha"
          ? "mt-1 text-[1.75rem] leading-[1.15] sm:text-[2.125rem]"
          : "mt-1.5 text-[1.75rem] leading-[1.15] sm:text-[2rem]"
  return (
    <header
      data-slot="page-head"
      className={cn(
        "flex flex-wrap justify-between gap-3",
        variant === "patient" ? "items-end" : "items-start",
        variant === "doctor" && "gap-4",
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow ? (
          variant === "asha" ? (
            <p data-slot="eyebrow" className="text-sm font-bold uppercase tracking-[0.08em] text-sw-olive dark:text-sw-lime">
              {eyebrow}
            </p>
          ) : (
            <Eyebrow className={variant === "patient" ? undefined : "text-sm font-bold"}>
              {eyebrow}
            </Eyebrow>
          )
        ) : null}
        <h1
          className={cn(
            // Explicit dark: pair (re-audit 2B): text-sw-forest alone
            // is 1.39:1 on the dark field if the global .dark flip in
            // globals-base.css is ever lost/reordered — the heading
            // must carry its own AA pair in both themes.
            "break-words font-semibold tracking-[-0.015em] text-balance text-sw-forest dark:text-sw-cream",
            titleCls
          )}
        >
          {title}
          {accent ? (
            <>
              {" "}
              {variant === "doctor" ? (
                <span className="relative inline-block text-sw-olive dark:text-sw-lime">
                  {accent}
                  <span
                    aria-hidden
                    className="absolute inset-x-0 -bottom-1 h-[5px] rounded-full bg-sw-lime"
                  />
                </span>
              ) : (
                <span className="text-sw-olive dark:text-sw-lime">{accent}</span>
              )}
            </>
          ) : null}
        </h1>
        {sub ? (
          <p
            className={cn(
              "mt-2 max-w-2xl text-base leading-relaxed text-sw-muted dark:text-sw-cream/80",
              variant === "patient" && "sm:text-lg",
              variant === "asha" && "mt-1 text-lg leading-snug"
            )}
          >
            {sub}
          </p>
        ) : null}
      </div>
      {actionSlot ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actionSlot}</div>
      ) : null}
    </header>
  )
}

/**
 * Status pill: word + dot, never colour alone. One tone map for every
 * panel's statuses (doctor/lab/delivery/pharmacy/admin vocabularies).
 * Tones stay inside the emerald/ivory/gold palette; destructive keeps
 * the semantic red.
 */
const STATUS_TONES: Record<string, string> = {
  // calm / waiting
  SCHEDULED: "bg-sw-sage text-sw-forest",
  BOOKED: "bg-sw-sage text-sw-forest",
  ASSIGNED: "bg-sw-sage text-sw-forest",
  PENDING: "bg-sw-sage text-sw-forest",
  UPLOADED: "bg-sw-sage text-sw-forest",
  // in motion
  CONFIRMED: "bg-sw-mint text-sw-forest",
  ACCEPTED: "bg-sw-mint text-sw-forest",
  AT_PHARMACY: "bg-sw-mint text-sw-forest",
  PICKED_UP: "bg-sw-mint text-sw-forest",
  IN_TRANSIT: "bg-sw-mint text-sw-forest",
  SAMPLE_COLLECTED: "bg-sw-mint text-sw-forest",
  PROCESSING: "bg-sw-mint text-sw-forest",
  // ready / live (gold accent, forest ink)
  IN_PROGRESS: "bg-sw-lime text-sw-forest",
  ACTIVE: "bg-sw-lime text-sw-forest",
  ARRIVED: "bg-sw-lime text-sw-forest",
  REPORT_READY: "bg-sw-lime text-sw-forest",
  // done
  COMPLETED: "bg-sw-forest text-sw-cream",
  VERIFIED: "bg-sw-forest text-sw-cream",
  DELIVERED: "bg-sw-forest text-sw-cream",
  // closed / neutral
  CANCELLED: "border border-sw-hairline bg-sw-card text-sw-muted",
  EXPIRED: "bg-sw-sage text-sw-muted",
  // problem
  NO_SHOW: "bg-destructive/10 text-destructive",
  REJECTED: "bg-destructive/10 text-destructive",
  FAILED: "bg-destructive/10 text-destructive",
  PAST_DUE: "bg-destructive/10 text-destructive",
}

const PULSING = new Set(["IN_PROGRESS", "PROCESSING"])

export function StatusPill({
  status,
  label,
  className,
}: {
  status: string
  label?: string
  className?: string
}) {
  const tone = STATUS_TONES[status] || "bg-sw-sage text-sw-forest"
  return (
    <span
      data-slot="status-pill"
      className={cn(
        "inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-bold [overflow-wrap:anywhere]",
        tone,
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-2 shrink-0 rounded-full bg-current opacity-70",
          PULSING.has(status) && "motion-safe:animate-pulse"
        )}
      />
      {label || status.replace(/_/g, " ")}
    </span>
  )
}

/** Refresh pill (48px): icon-only on phone, labelled ≥sm. */
export function RefreshPill({
  onClick,
  label,
  className,
}: {
  onClick: () => void
  label: string
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "group inline-flex min-h-12 w-12 shrink-0 items-center justify-center gap-2 rounded-full border border-input bg-sw-card text-base font-bold text-sw-forest dark:text-sw-cream transition-[color,background-color,transform] duration-200 ease-out hover:bg-sw-sage motion-safe:active:scale-[0.98] sm:w-auto sm:px-5",
        panelFocusRing,
        className
      )}
    >
      <RefreshCw
        className="size-5 motion-safe:transition-transform motion-safe:group-active:rotate-180"
        aria-hidden
      />
      <span className="hidden sm:inline">{label}</span>
    </button>
  )
}

/**
 * Shimmer skeleton shaped like the screen it replaces; announced once.
 * Variants preserve each panel's prior shape:
 * - hero: mint hero band + ledger rows (pharmacy)
 * - queue: sheet hero + stat tiles + stacked cards (delivery)
 * - rows: bordered row list (admin)
 * - blocks: plain stacked blocks (ASHA)
 */
export function SkeletonRows({
  label,
  rows = 4,
  variant = "hero",
}: {
  label: string
  rows?: number
  variant?: "hero" | "queue" | "rows" | "blocks"
}) {
  if (variant === "blocks") {
    return (
      <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
        <span className="sr-only">{label}</span>
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="sw-skeleton h-24 w-full rounded-card" aria-hidden />
        ))}
      </div>
    )
  }
  if (variant === "rows") {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        className="overflow-hidden rounded-card border border-sw-hairline bg-sw-card"
      >
        <span className="sr-only">{label}</span>
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            aria-hidden
            className="flex items-center gap-4 border-sw-hairline px-4 py-4 [&:not(:first-child)]:border-t sm:px-5"
          >
            <div className="size-11 shrink-0 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none" />
            <div className="min-w-0 flex-1 space-y-2">
              <div
                className="h-4 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none"
                style={{ width: `${62 - i * 7}%` }}
              />
              <div className="h-3.5 w-2/5 animate-pulse rounded-full bg-sw-mint motion-reduce:animate-none" />
            </div>
            <div className="h-7 w-16 shrink-0 animate-pulse rounded-full bg-sw-sage motion-reduce:animate-none" />
          </div>
        ))}
      </div>
    )
  }
  if (variant === "queue") {
    return (
      <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
        <span className="sr-only">{label}</span>
        <div aria-hidden className="rounded-sheet bg-sw-mint p-5 sm:p-8">
          <div className="h-4 w-32 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="mt-3 h-11 w-2/3 max-w-sm rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="mt-5 grid grid-cols-3 gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 rounded-card bg-sw-card motion-safe:animate-pulse" />
            ))}
          </div>
        </div>
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            aria-hidden
            className="rounded-card border border-sw-hairline bg-sw-card p-5"
            style={{ opacity: 1 - i * 0.16 }}
          >
            <div className="h-7 w-1/2 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="mt-3 h-4 w-2/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="mt-5 h-14 w-full rounded-full bg-sw-sage motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    )
  }
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-3">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="rounded-card bg-sw-mint p-5">
        <div className="h-4 w-28 rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-3 h-11 w-2/3 max-w-sm rounded-full bg-sw-sage motion-safe:animate-pulse" />
        <div className="mt-3 h-4 w-1/2 max-w-xs rounded-full bg-sw-sage motion-safe:animate-pulse" />
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          aria-hidden
          className="flex items-center gap-4 rounded-card border border-sw-hairline bg-sw-card p-4 sm:p-5"
        >
          <div className="size-12 shrink-0 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-5 w-2/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
            <div className="h-4 w-1/3 rounded-full bg-sw-sage motion-safe:animate-pulse" />
          </div>
          <div className="h-9 w-20 shrink-0 rounded-full bg-sw-sage motion-safe:animate-pulse" />
        </div>
      ))}
    </div>
  )
}
