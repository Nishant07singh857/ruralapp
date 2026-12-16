import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * Clevaro pill sticker badge. Existing variants/API unchanged;
 * `lime` and `sticker` (white pill, as on Clevaro photo cards) are additive.
 */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-full border px-3.5 py-1.5 text-sm font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&>svg]:pointer-events-none [&>svg]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-sw-forest text-sw-cream [a&]:hover:bg-sw-forest-deep",
        secondary:
          "border-transparent bg-sw-sage text-sw-forest [a&]:hover:bg-sw-mint",
        lime: "border-transparent bg-sw-lime text-sw-forest [a&]:hover:bg-sw-mint",
        sticker:
          "border-sw-hairline bg-sw-card text-sw-forest [a&]:hover:bg-sw-sage",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground [a&]:hover:opacity-90 focus-visible:ring-destructive/30",
        outline:
          "border-sw-hairline bg-transparent text-sw-forest [a&]:hover:bg-sw-sage",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "span"

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
