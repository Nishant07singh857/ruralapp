// BackButton — the ONE back pattern (audit A-08): labelled pill,
// back arrow at the inline-start (RTL-mirrored), ≥48px target.
// Use on every detail screen instead of icon-only pills or the
// forward ↗ ArrowButton chip on a Back action. Label arrives
// translated via children (t('common.back')).

import * as React from "react"
import { ArrowLeft } from "lucide-react"

import { cn } from "@/lib/utils"

const backCls =
  "pressable inline-flex min-h-12 shrink-0 items-center gap-2 rounded-[0.75rem] border border-input bg-sw-card px-5 text-base font-semibold text-sw-forest outline-none transition-[color,background-color,transform] duration-200 ease-out hover:bg-sw-sage focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 motion-safe:active:scale-[0.98]"

export function BackButton({
  href,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "href"> & {
  /** When set, renders an anchor (public/auth detail pages). */
  href?: string
}) {
  if (href) {
    const { type: _type, ...anchorProps } = props as React.ComponentProps<"a"> &
      Record<string, unknown>
    return (
      <a href={href} data-slot="back-button" className={cn(backCls, className)} {...anchorProps}>
        <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
        {children}
      </a>
    )
  }
  return (
    <button
      type="button"
      data-slot="back-button"
      className={cn(backCls, className)}
      {...props}
    >
      <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" aria-hidden />
      {children}
    </button>
  )
}
