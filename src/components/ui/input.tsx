import * as React from "react"

import { cn } from "@/lib/utils"

/** Clevaro rounded-rect input (12px computed — globals-base field rule): white, --input border (light #5f7263 = 4.82:1 vs ivory, 5.16:1 vs white; dark #c6922a = 6.18:1 vs background — WCAG 1.4.11 ≥3:1; the decorative hairline is ~1.3:1 and must not outline fields, audit A-12). API unchanged. */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex min-h-12 w-full min-w-0 rounded-[0.75rem] border border-input bg-sw-card px-4 py-2.5 shadow-[inset_0_1px_2px_rgba(11,59,54,0.05),0_10px_24px_-20px_rgba(11,59,54,0.45)] text-base text-sw-ink transition-colors outline-none placeholder:text-sw-muted selection:bg-sw-lime selection:text-sw-forest file:inline-flex file:min-h-12 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-sw-forest disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-sw-olive focus-visible:ring-[3px] focus-visible:ring-sw-olive/35",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
