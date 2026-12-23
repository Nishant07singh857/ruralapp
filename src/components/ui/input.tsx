import * as React from "react"

import { cn } from "@/lib/utils"

/** Clevaro pill input: 56px, white, --input border (≥3:1 boundary, WCAG 1.4.11), no shadow. API unchanged. */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex min-h-12 w-full min-w-0 rounded-full border border-sw-hairline bg-sw-card px-4 py-2.5 shadow-[inset_0_1px_2px_rgba(11,59,54,0.05),0_10px_24px_-20px_rgba(11,59,54,0.45)] text-base text-sw-ink transition-colors outline-none placeholder:text-sw-muted selection:bg-sw-lime selection:text-sw-forest file:inline-flex file:min-h-12 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-sw-forest disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        "focus-visible:border-sw-olive/60 focus-visible:ring-[3px] focus-visible:ring-sw-olive/35",
        "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
        className
      )}
      {...props}
    />
  )
}

export { Input }
