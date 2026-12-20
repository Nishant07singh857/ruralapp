// Eyebrow — small ✦ kicker label above a headline (SectionHeader uses it).
// Use for: section kickers on cream/mint; tone="forest" on mint/sage fields.
// Not for: body text, badges (Sticker) or standalone headings.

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
  // Default forest: olive is 4.21:1 on mint / 4.35:1 on sage (AA fail);
  // forest is 10.59:1 / 10.95:1. tone="olive" only on cream/white.
  tone = "forest",
  children,
  ...props
}: React.ComponentProps<"p"> & { tone?: keyof typeof tones }) {
  return (
    <p
      data-slot="eyebrow"
      className={cn(
        "flex items-start gap-1.5 text-sm font-extrabold tracking-[0.08em] uppercase",
        tones[tone],
        className
      )}
      {...props}
    >
      <span aria-hidden="true" className="mt-[0.2em] shrink-0 text-sm leading-none">
        ✦
      </span>
      <span className="min-w-0 text-balance">{children}</span>
    </p>
  )
}
