// Sticker — small pill badge for status/category (lime/sage/white tones).
// Use for: short t() status labels on cards and rows; lime = highlight only.
// Not for: buttons, long text, or error messages (states.tsx ErrorState).

import * as React from "react"

import { cn } from "@/lib/utils"

const tones = {
  white: "border-sw-hairline bg-sw-card text-sw-forest",
  lime: "border-transparent bg-sw-lime text-sw-forest",
  sage: "border-transparent bg-sw-sage text-sw-forest",
  forest: "border-transparent bg-sw-forest text-sw-cream",
  cream: "border-sw-hairline bg-sw-cream text-sw-forest",
} as const

/**
 * White pill sticker for photo cards ("Most popular", "4.9 ★", …).
 * Decorative by default — pass already-translated children.
 * For status labels inside content, prefer ui/badge instead.
 */
export function Sticker({
  className,
  tone = "white",
  tilt = false,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  tone?: keyof typeof tones
  /** Slight Clevaro-style tilt. Disabled under reduced motion is moot (static). */
  tilt?: boolean
}) {
  return (
    <span
      data-slot="sticker"
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap [&>svg]:size-4",
        tones[tone],
        tilt && "-rotate-2",
        className
      )}
      {...props}
    >
      {children}
    </span>
  )
}
