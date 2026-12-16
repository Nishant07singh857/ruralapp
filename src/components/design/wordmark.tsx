import * as React from "react"

import { cn } from "@/lib/utils"

const sizes = {
  sm: "text-lg",
  md: "text-[22px]",
  lg: "text-3xl",
  xl: "text-4xl",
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
        "inline-flex items-baseline font-semibold tracking-tight whitespace-nowrap",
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
