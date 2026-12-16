import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { ArrowUpRight } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Clevaro-style pill button. API unchanged from the previous primitive
 * (variant/size/asChild + buttonVariants export); `lime` variant and the
 * `arrowChip` prop are additive.
 *
 * Sizes honour the touch floor: default CTA is 56px, `sm` is 48px.
 * Colours come only from the sw-* token classes (globals.css).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full text-base font-semibold whitespace-nowrap outline-none transition-colors motion-safe:transition-[color,background-color,transform] motion-safe:active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:ring-offset-2 focus-visible:ring-offset-sw-cream disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "bg-sw-forest text-sw-cream hover:bg-sw-forest-deep",
        lime: "bg-sw-lime text-sw-forest hover:bg-sw-mint",
        destructive:
          "bg-destructive text-destructive-foreground hover:opacity-90 focus-visible:ring-destructive/30",
        outline:
          "border border-sw-hairline bg-sw-card text-sw-forest hover:bg-sw-sage",
        secondary: "bg-sw-sage text-sw-forest hover:bg-sw-mint",
        ghost: "text-sw-forest hover:bg-sw-sage",
        link: "text-sw-forest underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-14 px-6 py-3 has-[>svg]:px-5",
        sm: "min-h-12 gap-1.5 px-5 py-2 text-base has-[>svg]:px-4",
        lg: "min-h-16 px-8 py-4 text-lg has-[>svg]:px-6",
        icon: "size-14",
        "icon-sm": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ButtonVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>

/** Contrasting circular ↗ chip that sits inside a pill CTA. */
function ArrowChip({
  variant = "default",
  className,
}: {
  variant?: ButtonVariant
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="arrow-chip"
      className={cn(
        "ms-1 inline-flex size-10 shrink-0 items-center justify-center rounded-full",
        variant === "lime" || variant === "secondary"
          ? "bg-sw-forest text-sw-lime"
          : "bg-sw-lime text-sw-forest",
        className
      )}
    >
      <ArrowUpRight className="size-5 rtl:-scale-x-100" />
    </span>
  )
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  arrowChip = false,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Append the Clevaro circular ↗ chip (ignored with asChild — use ArrowButton for links). */
    arrowChip?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? "default"}
      className={cn(
        buttonVariants({ variant, size }),
        arrowChip && !asChild && "pe-2",
        className
      )}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {children}
          {arrowChip ? <ArrowChip variant={variant ?? "default"} /> : null}
        </>
      )}
    </Comp>
  )
}

export { Button, buttonVariants, ArrowChip }
