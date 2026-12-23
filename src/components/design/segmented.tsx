"use client"

// Segmented — pill segmented control for 2-4 mutually exclusive views/filters.
// Use for: switching list scope (All / Pending / Done) without navigation.
// Not for: primary navigation, >4 options, or form selects (ui/select).
import * as React from "react"

import { cn } from "@/lib/utils"

export interface SegmentedOption {
  value: string
  label: React.ReactNode
  badge?: React.ReactNode
}

/**
 * Pill segmented control with a sliding forest indicator (transform
 * only, RTL-mirrored in globals). 48px+ targets, radiogroup semantics,
 * arrow-key travel. Built for 2–4 options; on phones the count badge sits under the label so long words
 * (Completed / Responded / Hindi) never break letter-by-letter at 320px.
 * Pass already-translated labels.
 */
export function Segmented({
  options,
  value,
  onChange,
  className,
  ariaLabel,
}: {
  options: SegmentedOption[]
  value: string
  onChange: (value: string) => void
  className?: string
  ariaLabel?: string
}) {
  const index = Math.max(0, options.findIndex((o) => o.value === value))
  const refs = React.useRef<Array<HTMLButtonElement | null>>([])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return
    e.preventDefault()
    const rtl = typeof document !== "undefined" && document.dir === "rtl"
    let next = index
    if (e.key === "Home") next = 0
    else if (e.key === "End") next = options.length - 1
    else {
      const dir = e.key === "ArrowRight" ? 1 : -1
      next = (index + (rtl ? -dir : dir) + options.length) % options.length
    }
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  if (options.length === 0) return null

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn(
        "relative grid w-full min-w-0 rounded-full border border-border bg-muted p-1",
        className
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="sw-seg-indicator pointer-events-none absolute inset-y-1 start-1 rounded-full bg-sw-forest shadow-lift dark:bg-sw-lime"
        style={
          {
            width: `calc((100% - 0.5rem) / ${options.length})`,
            "--sw-seg-i": index,
          } as React.CSSProperties
        }
      />
      {options.map((option, i) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              "sw-focusable relative z-10 flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full px-1.5 py-2 text-center text-sm leading-tight transition-colors duration-200 min-[600px]:flex-row min-[600px]:gap-1.5 min-[600px]:px-4 min-[600px]:text-base",
              selected ? "font-semibold text-white dark:text-sw-forest" : "font-medium text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="min-w-0 break-words">{option.label}</span>
            {option.badge != null ? (
              <span
                className={cn(
                  "sw-tabular inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-sm font-bold leading-none min-[600px]:min-h-6 min-[600px]:min-w-6 min-[600px]:px-1.5",
                  selected ? "bg-sw-lime text-sw-forest" : "bg-sw-mint text-sw-forest"
                )}
              >
                {option.badge}
              </span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
