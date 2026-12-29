// Success tick (top-5 design demo, 60fps pick): circle + check
// draw themselves in ~240ms so "ho gaya" is felt, not just read.
// Reduced-motion shows the finished tick instantly (globals-base).
export function SuccessTick({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 52 52" fill="none" aria-hidden className={`sw-success-tick ${className}`}>
      <circle cx="26" cy="26" r="24" stroke="var(--sw-forest)" strokeWidth="3" />
      <path d="M15 27l7.5 7.5L37 19" stroke="var(--sw-forest)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
