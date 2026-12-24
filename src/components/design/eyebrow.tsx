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
        // Sentence case, no letterspaced caps: the all-caps eyebrow on
        // every section read as a template/AI tell (re-audit round 2).
        "flex items-start gap-2 text-sm font-bold",
        tones[tone],
        className
      )}
      {...props}
    >
      <span className="min-w-0 text-balance">{children}</span>
    </p>
  )
}
