// Timeline — vertical step tracker (done / current / upcoming) with rail.
// Use for: order/delivery/approval progress with a known step sequence.
// Not for: free-form activity history (ActivityFeed) or navigation.

import * as React from "react"
import { Check } from "lucide-react"

import { cn } from "@/lib/utils"

export interface TimelineStep {
  label: React.ReactNode
  sub?: React.ReactNode
  state: "done" | "current" | "todo"
}

function StepDot({ state, index }: { state: TimelineStep["state"]; index: number }) {
  if (state === "done") {
    return (
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-forest text-sw-lime ring-4 ring-sw-mint"
      >
        <Check className="size-4.5" strokeWidth={3} />
      </span>
    )
  }
  if (state === "current") {
    return (
      <span
        aria-hidden="true"
        className="sw-dot-pulse flex size-9 shrink-0 items-center justify-center rounded-full bg-sw-lime ring-4 ring-sw-mint"
      >
        <span className="size-2.5 rounded-full bg-sw-forest" />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className="sw-tabular flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-border bg-card text-sm font-bold text-muted-foreground"
    >
      {index + 1}
    </span>
  )
}

/**
 * Order/visit progress timeline. Vertical (default) for detail
 * screens, horizontal for compact trackers. Done segments fill
 * forest, the current step pulses lime, todo steps stay quiet.
 * `aria-current="step"` marks where the user is.
 */
export function Timeline({
  steps,
  orientation = "vertical",
  className,
}: {
  steps: TimelineStep[]
  orientation?: "vertical" | "horizontal"
  className?: string
}) {
  if (steps.length === 0) return null

  if (orientation === "horizontal") {
    return (
      <ol data-slot="timeline" className={cn("flex min-w-0", className)}>
        {steps.map((step, i) => {
          const filled = step.state === "done"
          return (
            <li
              key={i}
              aria-current={step.state === "current" ? "step" : undefined}
              className="relative flex min-w-0 flex-1 flex-col items-center px-1 text-center"
            >
              {/* Connector halves so the line runs dot-centre to dot-centre. */}
              {i > 0 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute end-1/2 top-[18px] h-[3px] w-1/2 rounded-full",
                    steps[i - 1].state === "done" ? "bg-sw-forest" : "bg-border"
                  )}
                />
              ) : null}
              {i < steps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute start-1/2 top-[18px] h-[3px] w-1/2 rounded-full",
                    filled ? "bg-sw-forest" : "bg-border"
                  )}
                />
              ) : null}
              <span className="relative z-10">
                <StepDot state={step.state} index={i} />
              </span>
              <span
                className={cn(
                  "mt-2 text-sm leading-snug [overflow-wrap:anywhere]",
                  step.state === "todo" ? "font-medium text-muted-foreground" : "font-semibold text-foreground"
                )}
              >
                {step.label}
              </span>
              {step.sub ? (
                <span className="mt-0.5 text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]">{step.sub}</span>
              ) : null}
            </li>
          )
        })}
      </ol>
    )
  }

  return (
    <ol data-slot="timeline" className={cn("relative min-w-0", className)}>
      {steps.map((step, i) => {
        const last = i === steps.length - 1
        return (
          <li
            key={i}
            aria-current={step.state === "current" ? "step" : undefined}
            className="relative flex gap-3.5 pb-6 last:pb-0"
          >
            {!last ? (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute start-[17px] top-10 h-[calc(100%-2rem)] w-[3px] rounded-full",
                  step.state === "done" ? "bg-sw-forest" : "bg-border"
                )}
              />
            ) : null}
            <span className="relative z-10">
              <StepDot state={step.state} index={i} />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p
                className={cn(
                  "text-base leading-snug [overflow-wrap:anywhere]",
                  step.state === "todo" ? "font-medium text-muted-foreground" : "font-semibold text-foreground"
                )}
              >
                {step.label}
              </p>
              {step.sub ? (
                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{step.sub}</p>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
