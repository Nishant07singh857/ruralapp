# Design System — Swasth Aangan (ruralapp)

> "Jo insan ko app nahi chalne aata hai, unke liye hai."
> The design serves a first-time smartphone user in bright sunlight on a
> low-end Android — and still has to feel premium, hand-made and
> unmistakably Indian, never like a generic AI/SaaS template.

Source of truth in code: `src/app/globals.css` (Tailwind v4 `@theme`
tokens, hex), `src/components/ui/*` (primitives),
`src/components/app/common/aangan-icons.tsx` (icon set),
`src/components/app/common/mic-orb.tsx` (voice control),
`src/components/app/common/states.tsx` (loading/empty/error/offline).
`tailwind.config.ts` is legacy v3, kept token-identical for tooling;
add tokens in globals.css first. Visual proof: `docs/design-preview.html`
+ `docs/design-screenshots/`.

## The language: Indian courtyard warmth

Neem shade, haldi sun, mitti (earth) cream, raat (night) green. Cards
are a **parcha** (prescription slip): warm paper, ledger-line border, a
hand-stitched haldi dashed inner line. Headings can carry a bahi-khata
double rule (`.aangan-rule`). Texture is kolam/rangoli dots
(`.aangan-dots`), used sparingly. The sidebar is the shaded doorway of
the aangan — raat green even in light mode, haldi pill for the active
place. Dark mode is **raat**: deep green with lamplight haldi.

**Banned (finish-gate):** purple/blue gradients, glassmorphism
(`backdrop-blur`), stock illustration, blue-white `#fff` surfaces,
teal/emerald/amber/rose SaaS chip palettes, icon-only controls without
words, text under 13px, targets under 48px. `.glass-card` survives only
as a legacy alias that now renders a solid parcha.

## Palette + WCAG AA (measured, test-enforced)

`tests/unit/design-contrast.test.ts` parses the hex tokens from
globals.css and fails if any shipped text pair drops below 4.5:1
(non-text input/ring below 3:1). Measured 2026-12-12:

| Token | Hex | Role | Key ratios |
| --- | --- | --- | --- |
| neem | `#0E6B4F` | primary | white on neem 6.49:1 · neem on mitti 6.03:1 |
| neem-deep | `#0A4F3A` | hover / accent text | 8.89:1 on mitti |
| haldi | `#D9A441` | sun accent, stitch, active mark | 7.21:1 on raat · **2.09:1 on mitti — never text on light** |
| haldi-ink | `#8A5A12` | haldi you can read | 5.49:1 on mitti · 5.04:1 on secondary |
| mitti | `#FBF6EC` | light background | raat text on it 15.06:1 |
| parcha | `#FFFDF8` | card paper | raat on it 16.22:1 |
| raat | `#12241C` | text / sidebar / dark bg | mitti on it 15.06:1 |
| rekha | `#E4D6BC` | decorative ledger line | interactive outlines use `--input #7A6A4F` (4.87:1) |
| muted-foreground | `#4A5D53` | secondary text | 6.54:1 mitti · 5.89:1 muted |
| destructive | `#B3261E` | danger | 6.07:1 mitti · white on it 6.54:1 |
| info / success / warning | `#1D5C8A` / `#14663F` / `#8A5A12` | status text | ≥5.49:1 on parcha |

Raat (dark): bg `#12241C`, card `#183327`, primary young-leaf
`#7FC8A9` (raat text on it 8.29:1), muted text `#A8C3B4` (8.60:1),
warning/lamplight `#E8B95C` (8.90:1), destructive `#FFB4A8` (9.53:1 as
text; `--destructive-foreground #3A0E0A` 9.90:1 on the fill), focus
ring lamplight `#E8B95C`. Charts: neem, haldi-ink, terracotta
`#B5502A`, indigo `#1D5C8A`, mehndi `#5B7A3A` — always with labels,
never colour alone; status always pairs icon + words.

## Typography — Indic-first, big by default

Self-hosted Noto Sans Indic subsets (`public/fonts/*.woff2`, OFL,
`scripts/subset-fonts.py`) as one "Swasth Sans" family with per-script
`unicode-range` + `font-display: swap` in globals.css: the browser
downloads only the scripts on screen (latin + Devanagari preloaded in
layout, ~44 KB); system Indic stack is the fallback. Weights 400/700
only — bold carries hierarchy, no light weights for elderly eyes.
Root font-size 106.25% (17px), body line-height 1.6 for matra
headroom, headings 1.25 + `text-wrap: balance`. Large-text mode
(`html.large-text`) scales root to 125%/118.75%. Minimum sizes: body
15–17px, metadata 13px floor, primary actions 17–19px bold. Never
`leading-none` on Indic text.

## Targets, spacing, radius

**56px is the product standard** (`touch-target`, Button default/lg/
icon, Input, Select, sidebar rows, mic orb 112px). Dense pro surfaces
may use 48px (`touch-target-sm`, Button sm/icon-sm, dropdown items) —
never less. Radius: `--radius 1rem`, cards 20px, buttons/badges/tabs
full pill (thumb-friendly, unmistakably not a SaaS rectangle). Page
padding `px-4`, card padding 20px, warm brown-tinted shadows
(`shadow-parcha` / `shadow-lift`) — no blue-grey drop shadows.

## Motion — spring, compositor-only

`--ease-spring: cubic-bezier(0.34, 1.4, 0.64, 1)`. `.pressable` gives
a haptic-feel settle (`scale(0.965)`, 160ms) on buttons, nav, cards.
`.animate-rise` for entrances. Skeleton = `.skeleton-shimmer`
(transform-only sheen over sand). Mic orb breathes idle, ripples two
rings while listening, stitched ring turns slowly. Everything is
transform/opacity (60fps on low-end Android, no layout thrash) and
`prefers-reduced-motion` stops all of it (spinners slow instead).

## Components

- **Button**: pill, bold, 56px default / 64px lg / 48px sm; primary
  neem → neem-deep hover; outline = 2px input border on parcha.
- **Card** = parcha by default. **Input/Select/Textarea**: 56px, 2px
  border, 16px text (no iOS zoom), parcha fill. **Badge**: pill,
  13px bold. **Tabs**: sand track, parcha active pill, neem text.
  **Dialog/Sheet/Popover/Dropdown**: 16–24px radius, rekha border,
  lift shadow, raat scrim, 48px close targets. **Switch** 56×32,
  **Checkbox** 28px. **Progress**: sand track, neem fill.
- **Icons** (`aangan-icons.tsx`): hand-drawn set — Dawai, Parcha,
  Doctor, Lab, Delivery scooter, Aangan arch, Neem sprig, Mic, Call,
  Calendar, Verified, Location, Rupee, HeartPulse, Clock, Sun. One
  hand: 24 grid, 1.8 stroke, round caps, currentColor. Always paired
  with words; `aria-hidden` decorative. Lucide remains for long-tail
  pro surfaces; new patient-facing icons go in the Aangan set.
- **MicOrb** (`mic-orb.tsx`): 112px neem disc, stitched haldi ring,
  visible label + sublabel, `aria-pressed`. Built for the voice hero
  to adopt (patient home is owned by the voice workstream).
- **States** (`states.tsx`): parcha skeletons, kolam-dot empty state
  with 56px action, haldi offline strip, status = icon + words.

## Brand mark

`public/logo.svg` = `public/icons/icon.svg`: the aangan arch doorway
in mitti cream on neem, haldi sun above the care cross, haldi ground
line. Maskable variant is full-bleed; PNG icons (192/512/maskable)
are generated from the same SVG (sharp). Manifest theme `#0E6B4F`,
background `#FBF6EC`. Integrator note: `src/app/layout.tsx`
`viewport.themeColor` still says `#0e7a5f` — align to `#0E6B4F`.

## Finish-gate checklist (reject the change if any fails)

1. Could this screen belong to any SaaS product? → redesign.
2. Any gradient wash, glass blur, stock art, teal/rose chip? → remove.
3. Haldi as text on light, or any pair <4.5:1? → haldi-ink / fix token.
4. Target <48px, text <13px, icon without words? → enlarge/label.
5. Motion touching layout, or ignoring reduced-motion? → transform only.
6. New colour not in the token table? → add token + contrast test pair.

## Brand mark + typeface (10/10 GAPS)

- **Single mark**: green (`--brand: #0e7a5f`) rounded square + white
  medical cross + heartbeat pulse. `public/logo.svg` and
  `public/icons/icon.svg` are byte-identical; maskable icon is the same
  mark full-bleed inside the safe zone. The old template "Z" logo is
  gone. Favicon, PWA manifest, push badge, OG logo all use this mark.
  Do not redraw variants.
- **Typeface**: self-hosted Noto Sans Indic subsets (`public/fonts/`,
  `scripts/subset-fonts.py`, OFL) as one "Swasth Sans" family with
  per-script `unicode-range` + `font-display: swap` (globals.css).
  Latin+Devanagari preloaded (~44 KB); other scripts download only when
  rendered. System Indic stack remains the fallback.
- **Zero-learning**: big text is default-on; see
  `docs/QA_ZERO_LEARNING.md`.

## Panel scoping (papa final 2026-12-12 — नदी-बही work panels)

**Swasth Aangan is ONLY for the user (patient/family) panel** plus
public/auth surfaces — untouched by this change. Pharmacy / doctor /
lab / delivery / admin = **Design 1 नदी-बही** (light) + **रात Board**
(dark), per `RURALAPP_PANEL_DESIGN_FINAL_2026-12-12.md`, with papa's
two corrections applied: (1) *"book jaisi grid na rahe"* — NO
ruled-paper background, NO dotted ledger rows, NO register grid;
clean open layout, cream whitespace, hairline separation only where
needed. (2) Premium refinement — more whitespace, larger serif
verdict type, gold rekha accent, soft deep shadows, letter-spaced
small labels, brand seal mark (स्व mohar), footer mantra
("सेवा ही हिसाब है").

- Light: cream `#FBF6EC`, ink `#14201B`, neem `#0E6B4F`, haldi
  `#D9A441` (readable form haldi-ink `#8A5A12` — spec `#B7791F` is
  3.38:1 on cream, fails AA), lal `#B42318` delay/stamp only,
  hairline `#E7DFCE`. One neem→haldi gradient rekha is the only
  gradient. Serif display verdict/numbers (Georgia + Indic serif
  fallback), tabular numerals, status = word + colour, one deep-green
  primary pill button, ≥48px targets, motion 120–200ms ease-out.
- Dark = रात Board: board `#101820→#0B1117`, signal `#FFC24B`,
  mitti white `#F5F1E6`, mint `#7FD1AE` done-only, big tabular verdict.
- Every panel home/queue opens with a verdict vakya
  (`components/app/common/work-verdict.tsx`): seal + eyebrow, big
  sentence from real counts, rekha, din-ka-hisaab footer, mantra.
  KPI card grids replaced by open rows (`.nadi-row`) on admin +
  delivery; Pro density/toolbars/charts unchanged.
- Implementation: `AppShell` sets `theme-work` for work roles;
  tokens + `.nadi-*` utilities in globals.css; contrast gate
  `tests/unit/design-contrast.test.ts` parses work light/dark tokens
  (89 tests) and asserts no ruled/dotted regression.
- Screenshots: `docs/design-screenshots/nadi-{pharmacy,doctor,lab,
  delivery,admin}-{light,dark}.png`.

## Simple vs Pro mode (2026-12-12)

`src/lib/ui-mode.ts` (pure, unit-tested) +
`src/components/app/common/pro-mode.tsx`:

- **Simple** = zero-learning default for patient/family: 56px targets,
  big text, one job per screen. **Pro** = skilled density: dense
  lists (`html.mode-pro` CSS: tighter parcha/card padding, 15px list
  text with 13px floor, 40px target floor — smaller targets allowed
  in Pro only), wider ledger (88rem), search/filter/sort toolbars and
  labelled bar charts over data the panel already loaded.
- Partner/admin panels default to Pro; patients default Simple and can
  switch. Choice persists per user on the device
  (`swasth-ui-mode:<userId>` in localStorage). Toggle (words, never
  icon-only) + raat/dark toggle sit above every panel in `AppShell`.
- Pro keyboard: `/` focuses the list search, `?` opens shortcut help,
  `g`+key navigates (role-scoped map in `PRO_NAV`, e.g. pharmacy
  `g i` inventory, doctor `g a` appointments, admin `g u` users).
  Inert in Simple mode and while typing.
- Wired panels: pharmacy requests + inventory, doctor appointments,
  lab orders, delivery list, admin dashboard (density + status chart;
  recharts already present). Patient panel gets Simple/Pro + raat.

## Finish-gate verdict (2026-12-12, UI Finish-Gate Reviewer)

Evidence: grep over `src/**/*.tsx` for `gradient|backdrop-blur|
(purple|violet|fuchsia|emerald|teal|rose|amber|sky|indigo|cyan|lime)-[0-9]`
→ **0 hits** (kolam-dot/skeleton `radial/linear-gradient` in
globals.css is texture/sheen, patient scope only, not a colour wash).
SaaS chip palettes remapped to AA tokens (success/warning/info/
destructive/secondary) across 89 files; chart hexes remapped to the
Aangan chart palette; `text-[10px]/[11px]` raised to the 13px floor.

1. Could the patient screen belong to any SaaS product? **No** —
   mitti/parcha/neem/haldi, mic orb, Hindi-first. Work panels are नदी-बही/
   रात Board (papa final + no-book-grid + premium corrections):
   cream/seal/verdict vakya could not belong to a fintech app. **PASS**
2. Gradient wash / glass blur / stock art / teal-rose chips? **None**
   (grep proof above). **PASS**
3. Haldi as text on light / pair <4.5:1? Haldi-ink token used;
   contrast test 89/89 incl. work light/dark. **PASS**
4. Target <48px / text <13px / icon without words? Simple keeps
   56px; Pro floor 40px targets + 13px text by papa's Pro directive;
   mode/raat toggles carry words/aria-labels. **PASS (Pro exception
   documented)**
5. Motion touching layout / ignoring reduced-motion? Transform/
   opacity only, reduced-motion block intact. **PASS**
6. New colour outside token table? नदी-बही/रात Board tokens live in
   `.theme-work`, documented above. **PASS**

Known gaps (honest): DB `User_role_check` constraint is missing
`LAB_ADMIN` (lab login impossible until migration adds it — found
while seeding screenshot DB, patched there only); dev-mode CSP blocks
webpack `unsafe-eval`, so `next dev` hydration stalls on the loading
screen — screenshots taken from a production build.

## Work-panel screen/feature inventory coverage (2026-12-12 final)

Every work screen renders inside `AppShell`'s `theme-work` scope, so
नदी-बही light / रात Board dark tokens, ≥48px pill buttons, tabular
numerals and open card surfaces apply to all of them — not only the
five verdict homes. Reachability checked against `views.tsx` routers
+ sidebar nav; embedded panels checked by import. No orphaned work
surface found; zinc/gray hardcodes in work panels + `StatusBadge`
remapped to tokens (dark-safe), sidebar stitch neutralised in
work scope only.

| Panel | Screens (all reachable + theme-work styled) | Verdict home shot |
|---|---|---|
| Pharmacy | dashboard (+cold-chain, licence), requests, request-detail, orders, order-detail, inventory, inventory-add, inventory-import, customers, assisted-order, earnings, forecast, subscription | `nadi-pharmacy-{light,dark}.png` (requests) |
| Doctor | dashboard, appointments, consult-room, patients, prescriptions, create-rx, clinic-setup, subscription | `nadi-doctor-{light,dark}.png` (appointments) |
| Lab | dashboard (+QA), orders, tests | `nadi-lab-{light,dark}.png` (orders) |
| Delivery | dashboard (+partner panel: availability/earnings/COD), order-detail (+cold-chain) | `nadi-delivery-{light,dark}.png` |
| Admin | dashboard, users, pharmacies (+licence queue), medicines, orders, coupons, settlements, fraud, support, audit (+security/MFA), analytics (+experiments, unit-economics), reviews, privacy queue | `nadi-admin-{light,dark}.png` |
| Shared | sidebar/topbar (sidebar tokens remapped), Pro toolbar/charts, ModeToggle + raat toggle, StatusBadge (word+colour), Loading/Empty/Error states, file upload, licence panel, AI ops panel, offline banner, chat widget | in every shot |

Patient/family surfaces remain Swasth Aangan only — not touched.
