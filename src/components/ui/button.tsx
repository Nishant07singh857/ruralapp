import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { ArrowUpRight, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * Pill primary, 12px rounded-rect secondary (all-pill read as a template tell; secondary matches the 12px fields). Label 16px/600, height 48 (guide button 40-48 + touch 48). API unchanged from the previous primitive
 * (variant/size/asChild + buttonVariants export); `lime` variant and the
 * `arrowChip` prop are additive.
 *
 * Sizes honour the touch floor: default CTA is 56px, `sm` is 48px.
 * Colours come only from the sw-* token classes (globals.css).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[0.75rem] text-sm font-semibold tracking-[-0.01em] whitespace-nowrap outline-none transition-colors motion-safe:transition-[color,background-color,transform] motion-safe:active:scale-[0.98] focus-visible:ring-[3px] focus-visible:ring-sw-olive/50 focus-visible:ring-offset-2 focus-visible:ring-offset-sw-cream disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-5",
  {
    variants: {
      variant: {
        default: "rounded-full bg-[linear-gradient(180deg,var(--sw-forest-soft),var(--sw-forest))] text-sw-cream shadow-[0_14px_28px_-14px_rgba(11,59,54,0.65),inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-sw-forest-deep",
        lime: "rounded-full bg-[linear-gradient(180deg,var(--sw-lime-soft),var(--sw-lime))] text-sw-ink shadow-[0_14px_28px_-14px_rgba(198,146,42,0.7),inset_0_1px_0_rgba(255,255,255,0.5)] hover:brightness-[1.03]",
        destructive:
          "rounded-full bg-destructive text-destructive-foreground hover:opacity-90 focus-visible:ring-destructive/30",
        outline:
          "border border-input bg-sw-card text-sw-forest shadow-[0_8px_20px_-14px_rgba(11,59,54,0.4)] hover:border-sw-olive/50 hover:bg-sw-sage dark:text-sw-cream dark:hover:bg-white/10",
        secondary: "bg-sw-mint text-sw-forest hover:bg-sw-sage dark:bg-white/10 dark:text-sw-cream dark:hover:bg-white/15",
        ghost: "text-sw-forest hover:bg-sw-sage dark:text-sw-cream dark:hover:bg-white/10",
        link: "text-sw-forest underline-offset-4 hover:underline dark:text-sw-lime",
      },
      size: {
        default: "min-h-12 px-5 py-2.5 has-[>svg]:px-4",
        sm: "min-h-12 gap-1.5 px-5 py-2 text-sm has-[>svg]:px-4",
        lg: "min-h-14 px-7 py-3 text-base has-[>svg]:px-6",
        icon: "size-12 rounded-full",
        "icon-sm": "size-12 rounded-full",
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
        "ms-1 inline-flex size-9 shrink-0 items-center justify-center rounded-full",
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
  loading = false,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Append the Clevaro circular ↗ chip (ignored with asChild — use ArrowButton for links). */
    arrowChip?: boolean
    /**
     * In-flight state: spinner + disabled + aria-busy, label stays so
     * the button never changes width mid-tap. With asChild only
     * aria-busy/data-loading are set (Slot cannot inject a spinner) —
     * the child must render its own spinner and block activation.
     */
    loading?: boolean
  }) {
  const Comp = asChild ? Slot : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? "default"}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      disabled={asChild ? disabled : disabled || loading}
      className={cn(
        buttonVariants({ variant, size }),
        arrowChip && !asChild && !loading && "pe-2",
        className
      )}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading ? (
            <Loader2 aria-hidden="true" className="animate-spin" />
          ) : null}
          {children}
          {arrowChip && !loading ? (
            <ArrowChip variant={variant ?? "default"} />
          ) : null}
        </>
      )}
    </Comp>
  )
}

export { Button, buttonVariants, ArrowChip }
