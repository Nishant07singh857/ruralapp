// EmptyArt — decorative line illustration for empty states (aria-hidden).
// Use inside EmptyState (states.tsx) or a bare empty panel, kind matching content.
// Not for: conveying information alone — always pair with a t() heading.

import * as React from "react"

import { cn } from "@/lib/utils"

export type EmptyArtKind =
  | "box"
  | "calendar"
  | "pill"
  | "chart"
  | "shield"
  | "search"
  | "heart"
  | "doc"

/* Hand-drawn Clevaro scenes: mint arch, dashed orbit, lime sun,
   forest line-work. One small story per kind — never emoji, never a
   generic grey icon in a circle. Palette is fixed brand colour so the
   art reads the same on cream, white and forest-night cards. */
const FOREST = "#0b3b36"
const OLIVE = "#8a6414"
const LIME = "#e8c476"
const MINT = "#e3efe7"
const SAGE = "#edf3ec"

function Sparkle({ x, y, s = 7, fill = OLIVE }: { x: number; y: number; s?: number; fill?: string }) {
  return (
    <path
      d={`M ${x} ${y - s} Q ${x} ${y} ${x + s} ${y} Q ${x} ${y} ${x} ${y + s} Q ${x} ${y} ${x - s} ${y} Q ${x} ${y} ${x} ${y - s} Z`}
      fill={fill}
    />
  )
}

function Plus({ x, y, s = 6, stroke = FOREST }: { x: number; y: number; s?: number; stroke?: string }) {
  return (
    <path
      d={`M ${x - s} ${y} H ${x + s} M ${x} ${y - s} V ${y + s}`}
      stroke={stroke}
      strokeWidth="3.5"
      strokeLinecap="round"
      fill="none"
    />
  )
}

const line = {
  stroke: FOREST,
  strokeWidth: 3.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const

function Scene({ kind }: { kind: EmptyArtKind }) {
  switch (kind) {
    case "box":
      return (
        <g className="sw-float">
          <path d="M64 86 L46 68 L82 60 L94 86 Z" fill={MINT} {...line} />
          <path d="M136 86 L154 68 L118 60 L106 86 Z" fill={MINT} {...line} />
          <rect x="64" y="86" width="72" height="42" rx="7" fill="#ffffff" {...line} />
          <path d="M100 86 V128" stroke={OLIVE} strokeWidth="3" strokeDasharray="1 7" strokeLinecap="round" />
          <circle cx="100" cy="107" r="11" fill={LIME} />
          <Plus x={100} y={107} s={5} />
          <path d="M34 96 h14 M30 110 h18" stroke={OLIVE} strokeWidth="3.5" strokeLinecap="round" opacity="0.55" />
        </g>
      )
    case "calendar":
      return (
        <g className="sw-float">
          <rect x="60" y="50" width="80" height="78" rx="12" fill="#ffffff" {...line} />
          <path d="M60 74 H140" {...line} fill="none" />
          <path d="M60 62 a12 12 0 0 1 12-12 h56 a12 12 0 0 1 12 12 v12 H60 Z" fill={MINT} />
          <path d="M78 42 v16 M122 42 v16" {...line} fill="none" />
          <circle cx="78" cy="42" r="4" fill={LIME} stroke={FOREST} strokeWidth="3" />
          <circle cx="122" cy="42" r="4" fill={LIME} stroke={FOREST} strokeWidth="3" />
          {[0, 1, 2].map((row) =>
            [0, 1, 2, 3].map((col) => (
              <circle
                key={`${row}-${col}`}
                cx={76 + col * 16}
                cy={90 + row * 14}
                r="3.2"
                fill={row === 1 && col === 2 ? OLIVE : "#dce5da"}
              />
            ))
          )}
          <circle cx="108" cy="104" r="9" fill="none" stroke={FOREST} strokeWidth="3" />
          <path d="M104.5 104 l2.5 2.5 l4.5-5" fill="none" {...line} strokeWidth="3" />
        </g>
      )
    case "pill":
      return (
        <g className="sw-float">
          <g transform="rotate(14 128 104)">
            <rect x="104" y="82" width="48" height="44" rx="10" fill={SAGE} {...line} />
            {[0, 1].map((row) =>
              [0, 1, 2].map((col) => (
                <circle key={`${row}-${col}`} cx={116 + col * 12} cy={95 + row * 18} r="4.5" fill="#ffffff" stroke={OLIVE} strokeWidth="2.5" />
              ))
            )}
          </g>
          <g transform="rotate(-32 84 76)">
            <rect x="48" y="60" width="72" height="32" rx="16" fill="#ffffff" {...line} />
            <path d="M84 60 h20 a16 16 0 0 1 0 32 H84 Z" fill={LIME} />
            <path d="M84 60 V92" {...line} fill="none" />
          </g>
          <circle cx="66" cy="116" r="13" fill="#ffffff" {...line} />
          <path d="M56 116 H76" stroke={OLIVE} strokeWidth="3" strokeLinecap="round" />
          <Sparkle x={146} y={52} s={8} fill={OLIVE} />
        </g>
      )
    case "chart":
      return (
        <g className="sw-float">
          <path d="M52 44 V124 H152" fill="none" {...line} />
          <rect x="66" y="96" width="15" height="28" rx="5" fill={MINT} stroke={OLIVE} strokeWidth="3" />
          <rect x="90" y="82" width="15" height="42" rx="5" fill={LIME} stroke={FOREST} strokeWidth="3" />
          <rect x="114" y="64" width="15" height="60" rx="5" fill={FOREST} />
          <path d="M62 92 L94 74 L118 60 L144 42" fill="none" stroke={OLIVE} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="1 8" />
          <circle cx="144" cy="42" r="6" fill={LIME} stroke={FOREST} strokeWidth="3" />
          <Sparkle x={52} y={34} s={7} />
        </g>
      )
    case "shield":
      return (
        <g className="sw-float">
          <path
            d="M100 38 L134 50 V82 C134 106 120 120 100 130 C80 120 66 106 66 82 V50 Z"
            fill={MINT}
            {...line}
          />
          <path
            d="M100 50 L122 58 V82 C122 99 113 110 100 118 C87 110 78 99 78 82 V58 Z"
            fill="#ffffff"
            stroke={OLIVE}
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path d="M88 84 l9 9 l17-19" fill="none" {...line} strokeWidth="5" />
          <circle cx="138" cy="52" r="10" fill={LIME} stroke={FOREST} strokeWidth="3" />
          <Plus x={138} y={52} s={4.5} />
          <Sparkle x={56} y={58} s={7} />
        </g>
      )
    case "search":
      return (
        <g className="sw-float">
          <path d="M40 122 C62 108 74 122 92 112" fill="none" stroke={OLIVE} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="1 9" />
          <circle cx="92" cy="78" r="34" fill="#ffffff" {...line} strokeWidth="5" />
          <path d="M117 103 L142 128" {...line} strokeWidth="8" fill="none" />
          <path d="M92 96 C78 84 80 66 94 58 C106 70 104 88 92 96 Z" fill={LIME} stroke={FOREST} strokeWidth="3" strokeLinejoin="round" />
          <path d="M92 96 C92 84 94 72 94 60" fill="none" stroke={FOREST} strokeWidth="2.5" strokeLinecap="round" />
          <Sparkle x={146} y={48} s={8} />
          <circle cx="52" cy="52" r="4" fill={OLIVE} />
        </g>
      )
    case "heart":
      return (
        <g className="sw-float">
          <path
            d="M100 126 C66 102 54 84 54 66 C54 50 66 40 80 40 C90 40 97 45 100 52 C103 45 110 40 120 40 C134 40 146 50 146 66 C146 84 134 102 100 126 Z"
            fill={LIME}
            {...line}
          />
          <path
            d="M66 82 H86 L94 68 L104 96 L110 82 H134"
            fill="none"
            stroke={FOREST}
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="148" cy="44" r="11" fill="#ffffff" stroke={FOREST} strokeWidth="3" />
          <Plus x={148} y={44} s={5} stroke={OLIVE} />
          <Sparkle x={48} y={46} s={7} />
        </g>
      )
    case "doc":
      return (
        <g className="sw-float">
          <path d="M72 38 h38 l18 18 v72 a6 6 0 0 1-6 6 H72 a6 6 0 0 1-6-6 V44 a6 6 0 0 1 6-6 Z" fill="#ffffff" {...line} />
          <path d="M110 38 v18 h18" fill={MINT} {...line} />
          <path d="M80 72 h34 M80 86 h34 M80 100 h22" stroke={OLIVE} strokeWidth="4" strokeLinecap="round" opacity="0.65" />
          <circle cx="118" cy="116" r="14" fill={LIME} stroke={FOREST} strokeWidth="3" />
          <path d="M112 116 l4.5 4.5 L124 112" fill="none" {...line} strokeWidth="3.5" />
          <path d="M112 128 l-3 12 l9-5 l9 5 l-3-12" fill={FOREST} />
          <Sparkle x={52} y={56} s={7} />
        </g>
      )
  }
}

/**
 * Empty state with hand-crafted Clevaro art (gentle float, stilled by
 * reduced-motion). Title/sub/action arrive translated from the
 * caller. Use instead of a lone icon whenever a list can be empty.
 */
export function EmptyArt({
  kind,
  title,
  sub,
  action,
  className,
}: {
  kind: EmptyArtKind
  title: React.ReactNode
  sub?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="empty-art"
      className={cn(
        "relative min-w-0 overflow-hidden rounded-sheet border border-border bg-card px-6 py-7 text-center sm:py-9",
        className
      )}
    >
      <span aria-hidden="true" className="pointer-events-none absolute -top-16 start-1/2 size-56 -translate-x-1/2 rounded-full bg-sw-mint/70 rtl:translate-x-1/2" />
      <div className="relative flex flex-col items-center">
        <svg
          viewBox="0 0 200 150"
          aria-hidden="true"
          className="h-auto w-[min(11.5rem,62vw)] sm:w-[min(13.5rem,72vw)]"
        >
          <path d="M38 134 V80 a62 56 0 0 1 124 0 V134 Z" fill={MINT} />
          <circle cx="100" cy="82" r="57" fill="none" stroke={OLIVE} strokeWidth="2.5" strokeDasharray="2 8" strokeLinecap="round" opacity="0.45" />
          <circle cx="152" cy="34" r="9" fill={LIME} />
          <ellipse cx="100" cy="133" rx="58" ry="6.5" fill={SAGE} />
          <ellipse cx="100" cy="133" rx="40" ry="4.5" fill={OLIVE} opacity="0.18" />
          <Sparkle x={42} y={40} s={6} fill={OLIVE} />
          <circle cx="162" cy="86" r="3.5" fill={OLIVE} opacity="0.7" />
          <Scene kind={kind} />
        </svg>
        <p className="mt-4 max-w-md text-xl font-semibold leading-snug tracking-[-0.01em] text-card-foreground [overflow-wrap:anywhere]">
          {title}
        </p>
        {sub ? (
          <p className="mt-1.5 max-w-md text-base leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{sub}</p>
        ) : null}
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </div>
  )
}
