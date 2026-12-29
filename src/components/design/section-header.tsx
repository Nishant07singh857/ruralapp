import * as React from "react"

import { cn } from "@/lib/utils"
import { Eyebrow } from "./eyebrow"

/**
 * Section header: eyebrow + sans headline (h1 32/42 weight 700,
 * h2 20/26 weight 600 (1.618 golden scale) per the type scale in globals-base.css) whose
 * closing phrase (`accent`) is set in olive (light surfaces) or lime
 * (dark surfaces) — colour only, never italic. Optional copy/CTA.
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
          "tracking-[-0.02em] text-balance",
          headingLevel === 1 ? "font-bold" : "font-semibold",
          size === "lg"
            ? "text-3xl sm:text-4xl"
            : headingLevel === 3
              ? "text-lg sm:text-xl"
              : "text-xl sm:text-2xl"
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
            "max-w-prose text-base sm:text-lg",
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
