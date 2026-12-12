"use client";

import { cn } from "@/lib/utils";
import { MicIcon } from "./aangan-icons";

/**
 * MicOrb — the voice hero control (Swasth Aangan).
 * For the voice/home surface to adopt; patient/home.tsx is owned by the
 * voice agent, so this ships as a standalone component, not wired in.
 *
 * A neem disc with a hand-stitched haldi ring slowly turning, breathing
 * gently when idle; while listening, two soft rings ripple outward.
 * Motion is transform/opacity only (60fps on low-end Android) and stops
 * under prefers-reduced-motion (globals.css). Target is 112px — the
 * biggest, easiest thing to tap on the screen, by design: the user who
 * cannot operate an app should only have to find this one circle.
 */
export function MicOrb({
  listening = false,
  label,
  sublabel,
  onClick,
  disabled = false,
  className,
}: {
  listening?: boolean;
  /** Visible text under the orb, e.g. "बोलिए" — always show words. */
  label: string;
  sublabel?: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3", className)}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={label}
        className="pressable relative flex size-28 items-center justify-center rounded-full outline-none disabled:opacity-50"
      >
        {listening && (
          <>
            <span aria-hidden className="mic-orb-ring absolute inset-0 rounded-full border-[3px] border-haldi" />
            <span
              aria-hidden
              className="mic-orb-ring absolute inset-0 rounded-full border-[3px] border-primary"
              style={{ animationDelay: "0.9s" }}
            />
          </>
        )}
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full shadow-lift",
            listening ? "bg-neem-deep" : "bg-primary",
            !listening && "mic-orb-breathe",
          )}
        />
        {/* Stitched haldi ring, like thread on a parcha edge */}
        <span
          aria-hidden
          className="mic-orb-stitch absolute inset-[7px] rounded-full border-2 border-dashed border-haldi/90"
        />
        <MicIcon className="relative size-12 text-white" strokeWidth={2} />
      </button>
      <span className="text-center">
        <span className="block text-xl font-bold leading-snug">{label}</span>
        {sublabel && (
          <span className="block text-[15px] leading-relaxed text-muted-foreground">{sublabel}</span>
        )}
      </span>
    </div>
  );
}
