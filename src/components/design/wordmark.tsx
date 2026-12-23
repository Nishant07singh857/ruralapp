// Wordmark — the Swasth logotype (clean text wordmark, Clevaro-style).
// Use in headers/sidebar/auth at the documented sizes; colour via tone.
// Not for: in-body brand mentions (plain t() text) or as a button alone.

import * as React from "react"

import { cn } from "@/lib/utils"

// Showcase scale in rem (sidebar/header/auth-footer) so large-text
// mode scales the logotype too (audit A-21).
const sizes = {
  sm: "text-[1.125rem]",
  md: "text-[1.3125rem]",
  lg: "text-2xl",
  xl: "text-[2rem]",
} as const

/**
 * Clean "Swasth." wordmark — one weight, tight tracking, single accent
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
        "sw-display inline-flex items-baseline font-semibold tracking-[-0.01em] whitespace-nowrap",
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
