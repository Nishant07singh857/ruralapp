import * as React from "react"

import { cn } from "@/lib/utils"

/** Clevaro pill input: 56px, white, --input border (≥3:1 boundary, WCAG 1.4.11), no shadow. API unchanged. */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex min-h-14 w-full min-w-0 rounded-full border border-input bg-sw-card px-5 py-3 text-base text-sw-ink transition-colors outline-none placeholder:text-sw-muted selection:bg-sw-lime selection:text-sw-forest file:inline-flex file:min-h-12 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-sw-forest disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-sw-forest focus-visible:ring-[3px] focus-visible:ring-sw-olive/40",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
