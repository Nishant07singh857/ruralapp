// ArrowButton — primary pill CTA with the lime arrow chip (Clevaro signature).
// Use for: the ONE main action of a screen/hero. Keep label via t().
// Not for: secondary/destructive actions or dense toolbars (ui/button).

import * as React from "react"

import { cn } from "@/lib/utils"
import { ArrowChip, Button, buttonVariants } from "@/components/ui/button"
import type { VariantProps } from "class-variance-authority"

type ArrowButtonProps = Omit<React.ComponentProps<"button">, "href"> &
  VariantProps<typeof buttonVariants> & {
    /** When set, renders an anchor styled as the pill CTA instead of a button. */
    href?: string
  }

/**
 * The signature Clevaro CTA: pill + contrasting circular ↗ chip.
 * 56px tall by default (size="default"). Use `href` for navigation,
 * otherwise it is a plain button (onClick etc. pass through).
 */
export function ArrowButton({
  href,
  variant,
  size,
  className,
  children,
  ...props
}: ArrowButtonProps) {
  if (href) {
    const { type: _type, ...anchorProps } = props as React.ComponentProps<"a"> &
      Record<string, unknown>
    return (
      <a
        href={href}
        data-slot="arrow-button"
        data-variant={variant ?? "default"}
        className={cn(buttonVariants({ variant, size }), "pe-2", className)}
        {...anchorProps}
      >
        {children}
        <ArrowChip variant={variant ?? "default"} />
      </a>
    )
  }

  return (
    <Button
      variant={variant}
      size={size}
      arrowChip
      className={className}
      {...props}
    >
      {children}
    </Button>
  )
}
