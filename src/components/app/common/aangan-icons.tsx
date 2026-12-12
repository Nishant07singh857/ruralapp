import * as React from "react";

/**
 * Swasth Aangan icon set — hand-drawn for this product, not a stock pack.
 * One hand: 24×24 grid, 1.8 stroke, round caps/joins, currentColor,
 * slightly imperfect curves (neem leaf vein, parcha fold) so the set
 * reads human at a glance. Decorative by default (aria-hidden); the
 * label next to the icon always carries the meaning for zero-learning
 * users — never icon-only without an aria-label on the control.
 */
type IconProps = React.SVGProps<SVGSVGElement>;

function base(props: IconProps) {
  return {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
    ...props,
  };
}

/** Dawai — medicine bottle with haldi cap line. */
export function DawaiIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M9 3.5h6M10 3.5v3l-2.2 2.6A2 2 0 0 0 7.3 10.4v8.1a2 2 0 0 0 2 2h5.4a2 2 0 0 0 2-2v-8.1a2 2 0 0 0-.5-1.3L14 6.5v-3" />
      <path d="M7.3 13.5h9.4M12 15.8v3M10.5 17.3h3" />
    </svg>
  );
}

/** Parcha — prescription slip with folded corner + handwriting lines. */
export function ParchaIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 3.5h8L18.5 8v12a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V5A1.5 1.5 0 0 1 6 3.5Z" />
      <path d="M14 3.5V8h4.5M8 12.2c1.6-.7 3.2.6 4.8 0M8 15.6c1.6-.7 3.2.6 4.8 0M8 19h4" />
    </svg>
  );
}

/** Doctor — stethoscope, chest-piece as a small sun disc. */
export function DoctorIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5.5 4v5a4.5 4.5 0 0 0 9 0V4M5.5 4H4m1.5 0H7m6 0h1.5M14.5 4H16" />
      <path d="M10 13.5v2a4.5 4.5 0 0 0 4.5 4.5h.8" />
      <circle cx="18.2" cy="17.8" r="2.3" />
      <circle cx="18.2" cy="17.8" r="0.4" fill="currentColor" />
    </svg>
  );
}

/** Lab — test flask with bubbles. */
export function LabIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M10 3.5h4M11 3.5v5.2L5.8 18a2 2 0 0 0 1.8 3h8.8a2 2 0 0 0 1.8-3L13 8.7V3.5" />
      <path d="M8.2 14.5h7.6" />
      <circle cx="10.6" cy="17.4" r="0.5" fill="currentColor" />
      <circle cx="13.8" cy="18.6" r="0.5" fill="currentColor" />
    </svg>
  );
}

/** Delivery — scooter, the village workhorse. */
export function DeliveryIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="5.5" cy="17.5" r="2.6" />
      <circle cx="18" cy="17.5" r="2.6" />
      <path d="M5.5 17.5 8.8 10h4.4l2.2 4.9h2.6M8.8 10 7.2 6.2H4.8M13.2 10l1.6-4.5h2.7" />
      <path d="M10.5 17.5h4.9" />
    </svg>
  );
}

/** Aangan — home under a neem leaf arch. */
export function AanganIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 20.5v-8.2C4 7.6 7.6 4 12 4s8 3.6 8 8.3v8.2" />
      <path d="M2.8 20.5h18.4M9.5 20.5v-5.2a2.5 2.5 0 0 1 5 0v5.2" />
      <path d="M12 4c.2-1 .9-1.7 2-2-.1 1.1-.7 1.9-2 2Z" />
    </svg>
  );
}

/** Neem leaf — brand sprig, asymmetric vein. */
export function NeemIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 19.5C5 11 10.5 5 19.5 4.5c.3 9-5.5 14.7-13.2 14.9" />
      <path d="M5 19.5C7.5 15 11.5 10.5 16.5 7M9.2 14.8l-2.6-.4M12.4 11.4l-2.7-.6M15.4 8.4l-2.5-.8" />
    </svg>
  );
}

/** Mic — for voice-first controls. */
export function MicIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7" />
    </svg>
  );
}

/** Call — handset with sound arcs. */
export function CallIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5.2 4.5h3.4l1.3 4.2-2 1.7a12.5 12.5 0 0 0 5.7 5.7l1.7-2 4.2 1.3v3.4a2 2 0 0 1-2.1 2A17.5 17.5 0 0 1 3.2 6.6a2 2 0 0 1 2-2.1Z" />
    </svg>
  );
}

/** Calendar — appointment day, haldi dot on the date. */
export function CalendarIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3.5v4M16 3.5v4" />
      <circle cx="12" cy="15.2" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Verified — shield with tick (pharmacy/doctor trust mark). */
export function VerifiedIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3.2 5 5.6v5.6c0 4.6 3 7.9 7 9.6 4-1.7 7-5 7-9.6V5.6Z" />
      <path d="m8.8 11.8 2.2 2.2 4.2-4.4" />
    </svg>
  );
}

/** Location — pin with courtyard dot. */
export function LocationIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 21s-6.8-5.6-6.8-10.4a6.8 6.8 0 0 1 13.6 0C18.8 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.4" r="2.4" />
    </svg>
  );
}

/** Rupee — coin with ₹ strokes. */
export function RupeeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M9 8h6M9 10.6h6M9 8c2.8 0 4.4 1 4.4 2.6S11.8 13.4 9 13.4l4.6 4.4" />
    </svg>
  );
}

/** Heart-pulse — care mark. */
export function HeartPulseIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 20.3S4 15.6 4 9.9A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.9c0 5.7-8 10.4-8 10.4Z" />
      <path d="M6.5 12h3l1.3-2.6 1.9 4.4 1.3-1.8h3.5" />
    </svg>
  );
}

/** Clock — waiting / timing. */
export function ClockIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.2 2" />
    </svg>
  );
}

/** Sun — haldi sun over the aangan (morning / greeting). */
export function SunIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="13" r="4" />
      <path d="M12 4.5v2M5.2 7.2l1.4 1.4M18.8 7.2l-1.4 1.4M3.5 20.5h17" />
    </svg>
  );
}
