import * as React from "react"

import { cn } from "@/lib/utils"

const tones = {
  olive: "text-sw-olive",
  // On mint/sage fields olive fails AA — forest carries the accent.
  forest: "text-sw-forest",
  lime: "text-sw-lime",
  cream: "text-sw-cream",
  muted: "text-sw-muted",
} as const

/**
 * Clevaro eyebrow label: ✦ + uppercase letterspaced text.
 * Pass already-translated children (i18n key resolved by the caller).
 * Note: uppercase/tracking is a Latin device — Indic scripts render
 * unchanged, which is fine; weight + colour still carry the hierarchy.
 */
export function Eyebrow({
  className,
  tone = "olive",
  children,
  ...props
}: React.ComponentProps<"p"> & { tone?: keyof typeof tones }) {
  return (
    <p
      data-slot="eyebrow"
      className={cn(
        "flex items-center gap-1.5 text-xs font-extrabold tracking-[0.18em] uppercase",
        tones[tone],
        className
      )}
      {...props}
    >
      <span aria-hidden="true" className="text-sm leading-none">
        ✦
      </span>
      <span>{children}</span>
    </p>
  )
}
