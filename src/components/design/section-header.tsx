import * as React from "react"

import { cn } from "@/lib/utils"
import { Eyebrow } from "./eyebrow"

/**
 * Clevaro section header: ✦ eyebrow + medium-weight headline whose
 * closing phrase (`accent`) is set in olive (light surfaces) or lime
 * (dark surfaces), optional supporting copy and CTA/action slot.
 * All strings arrive as props — resolve i18n keys in the caller.
 */
export function SectionHeader({
  eyebrow,
  title,
  accent,
  copy,
  action,
  align = "start",
  tone = "light",
  size = "md",
  headingLevel = 2,
  className,
}: {
  eyebrow?: React.ReactNode
  title: React.ReactNode
  /** Closing phrase rendered in the accent colour, after `title`. */
  accent?: React.ReactNode
  copy?: React.ReactNode
  action?: React.ReactNode
  align?: "start" | "center"
  /** "mint" = light header sitting on a mint/sage field (forest accent, AA). */
  tone?: "light" | "dark" | "mint"
  size?: "md" | "lg"
  headingLevel?: 1 | 2 | 3
  className?: string
}) {
  const Heading = `h${headingLevel}` as "h1" | "h2" | "h3"
  const centered = align === "center"

  return (
    <div
      data-slot="section-header"
      className={cn(
        "flex flex-col gap-3",
        centered && "items-center text-center",
        tone === "dark" ? "text-sw-cream" : "text-sw-ink",
        className
      )}
    >
      {eyebrow ? (
        <Eyebrow tone={tone === "dark" ? "lime" : tone === "mint" ? "forest" : "olive"}>{eyebrow}</Eyebrow>
      ) : null}
      <Heading
        className={cn(
          "font-semibold tracking-[-0.015em] text-balance",
          size === "lg"
            ? "text-[2rem] leading-[1.1] sm:text-[2.625rem]"
            : "text-[1.75rem] leading-[1.14] sm:text-[2.25rem]"
        )}
      >
        {title}
        {accent ? (
          <>
            {" "}
            <span className={tone === "dark" ? "text-sw-lime" : tone === "mint" ? "text-sw-forest" : "text-sw-olive"}>
              {accent}
            </span>
          </>
        ) : null}
      </Heading>
      {copy ? (
        <p
          className={cn(
            "max-w-prose text-base leading-relaxed sm:text-lg",
            tone === "dark" ? "text-sw-cream/80" : "text-sw-muted"
          )}
        >
          {copy}
        </p>
      ) : null}
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  )
}
