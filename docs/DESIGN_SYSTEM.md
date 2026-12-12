# Design System — Swasth (ruralapp)

Source of truth in code: `src/app/globals.css` (Tailwind v4 `@theme`
tokens, oklch), `src/components/ui/*` (shadcn/Radix primitives),
`src/components/app/common/states.tsx` (loading/empty/error/offline).
`tailwind.config.ts` is a legacy Tailwind-v3 file and is **not** what
Tailwind v4 reads — do not add tokens there (integrator: consider
deleting it to stop confusion; check nothing imports it first).

Audience constraints drive every choice: low-end Android phones, bright
sunlight, elderly users, Hindi-first, intermittent networks. Legibility
and 48px targets beat visual novelty.

## Colour tokens + WCAG AA contrast (measured 2026-12-12, partition E)

Ratios computed from the oklch tokens (converted to sRGB, WCAG relative
luminance). AA requires ≥4.5:1 normal text, ≥3:1 large text and
non-text UI boundaries/focus (1.4.11).

### Light theme — failures found and fixed

| Pair | Before | After | Token change |
| --- | --- | --- | --- |
| primary-foreground on primary (buttons) | 4.34:1 ❌ | **5.28:1** ✅ | `--primary` L 0.55 → 0.50 |
| primary text/links on background | 4.34:1 ❌ | **5.28:1** ✅ | (same) |
| primary on card | 4.52:1 | **5.51:1** ✅ | (same) |
| success text on card | 3.73:1 ❌ | **5.41:1** ✅ | `--success` L 0.60 → 0.51 |
| warning text on card | 2.31:1 ❌ | **5.47:1** ✅ | `--warning` L 0.75 → 0.53 |
| info text on card | 3.81:1 ❌ | **5.41:1** ✅ | `--info` L 0.60 → 0.51 |
| destructive text on muted | 4.26:1 ❌ | **4.60:1** ✅ | `--destructive` L 0.577 → 0.55 |
| input border vs background (non-text) | 1.29:1 ❌ | **3.46:1** ✅ | `--input` L 0.90 → 0.62 |
| ring (focus) vs background | 4.34:1 | **5.28:1** ✅ | `--ring`, `--sidebar-ring`, `--sidebar-primary` follow primary |

Already passing, unchanged: foreground/background 17.97:1,
muted-foreground on background 5.70:1 (on muted 5.30:1, on card
5.94:1), secondary pair 14.20:1, accent pair 13.43:1,
destructive on card 5.15:1 after fix.

Notes: `--border` (decorative dividers) stays light at 1.29:1 — WCAG
1.4.11 applies to boundaries needed to identify a component, which is
`--input`'s job; do not use `--border` alone to outline an interactive
control. `--chart-*` are data-viz fills (≥3:1 against card for the
series that carry meaning; always pair charts with labels/values, never
colour alone). Status badges in `states.tsx` use Tailwind 100/800
pairs (e.g. amber-100/amber-800) which pass AA; keep that pattern.

### Dark theme — verified, no changes needed

foreground/background 17.30:1, muted-foreground/card 6.66:1,
primary-foreground/primary 7.43:1, primary/background 7.68:1,
destructive/card 6.09:1, success 6.98:1, warning 8.84:1, info 6.82:1,
ring/background 7.68:1. All ✅.

Rule for new tokens: compute the ratio before merging; text tokens must
pass on background, card, **and** muted. Never convey status by colour
alone — pair with icon + text label (see `StatusBadge`,
`AvailabilityPill`).

## Typography

- Stack (set in `src/app/layout.tsx`, no webfont download — build must
  work offline and Geist has no Devanagari):
  `system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans',
  'Noto Sans Devanagari', 'Hind', Arial, sans-serif`.
  Android (primary rural device) ships Roboto + Noto Sans Devanagari;
  Bengali/Tamil/Marathi fall back to platform Noto fonts automatically.
- Mono: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
  (coupon/referral codes, ids).
- Scale: Tailwind defaults; body text ≥14px (`text-sm`) for patient
  flows, primary actions `text-base`; avoid `text-[11px]` for anything
  the user must act on (metadata only).
- Large-text mode: `html.large-text` scales root to 118.75% (112.5%
  ≥768px) so rem sizing grows together. Respect it: use rem/Tailwind
  spacing, not fixed px heights on text containers.
- Line height: default leading for Devanagari (matras need headroom);
  do not use `leading-none` on Hindi text.

## Spacing, radius, targets

- 4px spacing scale (Tailwind). Page padding `px-4`, card padding
  `p-4`, section gaps `space-y-4` in patient flows.
- Radius: `--radius: 0.625rem`; sm/md/lg/xl derived in `@theme`.
- Touch targets: patient primary actions and icon buttons ≥48px
  (`min-h-12 min-w-12`, or the `touch-target` utility in globals.css).
  WCAG 2.5.8 AA minimum is 24px; 48px is our product standard for
  elderly/low-end-device use. Inline text links in prose are exempt.
- Breakpoints: mobile-first; `md:` for desktop shell (sidebar),
  bottom nav + `pb-16` clearance on mobile.

## Component states (use, don't reinvent)

From `src/components/app/common/states.tsx` — every patient list/detail
view must use these instead of ad-hoc spinners/text:

- `LoadingState` (role=status, aria-live) / `MedicineCardSkeleton`,
  `OrderCardSkeleton` (aria-hidden decoration).
- `EmptyState` — icon + title + message + optional 48px action.
- `ErrorState` — destructive alert + 48px Retry.
- `OfflineBanner` (role=status), `StatusBadge`, `AvailabilityPill`,
  `Freshness`, `Currency` (paise in, formatted INR out).
- Buttons (`src/components/ui/button.tsx`): default/secondary/outline/
  ghost/destructive/link; sizes sm/default/lg/icon. Patient primary
  CTA = `size="lg"` + `min-h-12`. Disabled = `disabled` attribute
  (never colour-only), loading = spinner + label stays visible.
- Focus: global `:focus-visible` 3px ring in globals.css; shadcn
  primitives add their own ring. Never `outline-none` without a
  replacement indicator.
- Motion: `prefers-reduced-motion` block in globals.css disables
  decorative animation; spinners slow instead of stopping. New
  animations must be covered by that block.
- Forms: visible `<Label htmlFor>` + matching `id` (placeholder is not
  a label); icon-only buttons need `aria-label` from i18n; errors in
  text, not colour alone.

## Brand assets

- `public/logo.svg`: dark rounded square (#2D2D2D) with a white "Z"
  mark and a subtle opacity "breathe" animation. Used as favicon
  (`metadata.icons`) and OG logo. It is **not** used in the app chrome:
  header/footer render a `HeartPulse` icon in a primary-coloured tile
  + "Swasth" wordmark (`(public)/_components.tsx`, app-shell).
  ⚠️ Inconsistency to resolve (design decision, not done here): favicon
  Z-mark vs in-app heart-pulse tile, and logo grey #2D2D2D vs brand
  primary green (now oklch 0.50 0.13 160 ≈ #007948). Pick one mark;
  until then do not add new logo usages. The SVG's internal animation
  ignores `prefers-reduced-motion` (external SVG) — another reason to
  replace or simplify it. `viewport.themeColor` #0e7a5f is close to but
  not exactly the primary token; align when the mark is decided.
- Icons: `lucide-react` only, `aria-hidden` when decorative, sized
  h-4/h-5 in buttons, h-6 in nav.

## Accessibility baseline (summary)

Skip link to `#main-content` on every page; dynamic `<html lang>` from
the chosen locale (`HtmlLangSync`); landmarks (`header/nav/main/
footer`); 48px targets; AA contrast above; reduced motion; large-text
mode. Public statement: `/accessibility` (honest: AA target, external
audit pending). CI: axe-core job proposed in
`ruralapp-180d-parts/E/ci-jobs.yml` (npx-based, no new dependency).
