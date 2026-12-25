// Wordmark — the Swasth logotype (clean text wordmark, Clevaro-style).
// Use in headers/sidebar/auth at the documented sizes; colour via tone.
// Not for: in-body brand mentions (plain t() text) or as a button alone.

import * as React from "react"

import { cn } from "@/lib/utils"

// Scale tokens (rem) so large-text scales the logotype too:
// sm 18 / md 20 (header default) / lg 24 / xl 32, weight 700.
const sizes = {
  sm: "text-lg",
  md: "text-xl",
  lg: "text-2xl",
  xl: "text-4xl",
} as const

/**
 * Clean "Swasth." wordmark — sans 700 (never serif), tight Latin
 * tracking, single accent
 * dot, never a badge/box/gradient (owner spec, Clevaro-style).
 * `label` lets callers pass the localised app name (t('app.name')) so
 * the wordmark follows the chosen language/script; the dot is added
 * unless the label already ends with one.
 * tone="dark" = forest text for light surfaces; tone="light" = cream
 * text for forest/photo surfaces.
 */
export function Wordmark({
  label = "Swasth",
  size = "md",
  tone = "dark",
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  label?: string
  size?: keyof typeof sizes
  tone?: "dark" | "light"
}) {
  const text = label.replace(/\.+$/, "")
  return (
    <span
      data-slot="wordmark"
      className={cn(
        "inline-flex items-baseline font-sans font-bold leading-[1.1] tracking-[-0.02em] whitespace-nowrap",
        sizes[size],
        tone === "dark" ? "text-sw-forest" : "text-sw-cream",
        className
      )}
      {...props}
    >
      {text}
      <span aria-hidden="true" className={tone === "dark" ? "text-sw-olive" : "text-sw-lime"}>
        .
      </span>
    </span>
  )
}
