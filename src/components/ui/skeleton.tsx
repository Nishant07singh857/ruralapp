import { cn } from "@/lib/utils"

/** Sage placeholder block; pulse respects prefers-reduced-motion. API unchanged. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-[20px] bg-sw-sage motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
