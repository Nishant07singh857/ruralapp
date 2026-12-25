// Eyebrow — small ✦ kicker label above a headline (SectionHeader uses it).
// Use for: section kickers on cream/mint; tone="forest" on mint/sage fields.
// Not for: body text, badges (Sticker) or standalone headings.

import * as React from "react"

import { cn } from "@/lib/utils"

const tones = {
  // Dark variants are AA at 14px on dark fields (lime 10.31:1 bg /
  // 5.58:1 mint-dark; cream 14.25:1 bg) — globals-base also pins
  // these unlayered so a caller colour class cannot sink them.
  olive: "text-sw-olive dark:text-sw-lime",
  // On mint/sage fields olive fails AA — forest carries the accent.
  forest: "text-sw-forest dark:text-sw-cream",
  lime: "text-sw-lime",
  cream: "text-sw-cream",
  muted: "text-sw-muted dark:text-sw-lime",
} as const

/**
 * Eyebrow label: 14px floor tier, 600, sentence case, no tracking
 * (Indic-safe; all-caps letterspacing read as a template tell).
 * Pass already-translated children (i18n key resolved by the caller).
 */
export function Eyebrow({
  className,
  // Default forest for hierarchy; olive (#7a560f) now passes AA small
  // text on ivory/white/mint/sage alike (5.61:1 worst case).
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
        "flex items-start gap-2 text-xs font-semibold",
        tones[tone],
        className
      )}
      {...props}
    >
      <span className="min-w-0 text-balance">{children}</span>
    </p>
  )
}
