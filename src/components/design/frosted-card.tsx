// FrostedCard — translucent blurred card that sits ON a photo/gradient field.
// Use for: overlays on hero imagery where the field must show through.
// Not for: normal content sections on flat backgrounds (SectionCard).

import * as React from "react"

import { cn } from "@/lib/utils"

const paddings = {
  none: "",
  sm: "p-4",
  md: "p-5",
  lg: "p-6 sm:p-8",
} as const

/**
 * Floating frosted card for use over photos/hero surfaces (Clevaro).
 * Solid-enough fallback (85% opacity) when backdrop-filter is missing
 * or disabled — text contrast never depends on the blur.
 */
export function FrostedCard({
  className,
  tone = "light",
  padding = "md",
  ...props
}: React.ComponentProps<"div"> & {
  tone?: "light" | "dark"
  padding?: keyof typeof paddings
}) {
  return (
    <div
      data-slot="frosted-card"
      className={cn(
        "rounded-sheet border shadow-[0_32px_64px_-36px_rgba(7,42,38,0.65)] backdrop-blur-xl",
        tone === "light"
          ? "border-sw-card/60 bg-sw-card/85 text-sw-ink supports-[backdrop-filter]:bg-sw-card/65"
          : "border-sw-cream/25 bg-sw-forest-deep/85 text-sw-cream supports-[backdrop-filter]:bg-sw-forest-deep/65",
        paddings[padding],
        className
      )}
      {...props}
    />
  )
}
