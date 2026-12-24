import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Swasth Aangan contrast gate: parses the real hex tokens out of
 * globals-base.css + globals-app.css (panel-only tokens/theme-work
 * moved there 2026-12-22 for the CSS bundle budget; globals.css
 * imports both) and asserts WCAG AA for every text pair we ship.
 * If someone tweaks a token into illegibility, this fails — by design.
 */
const css =
  readFileSync(join(process.cwd(), "src/app/globals-base.css"), "utf8") +
  "\n" +
  readFileSync(join(process.cwd(), "src/app/globals-app.css"), "utf8");

function tokens(block: string, mergeAll = false): Record<string, string> {
  // mergeAll: :root/.dark token blocks are split across
  // globals-base.css (shared) and globals-app.css (panel-only vars).
  // (.theme-work must NOT merge: ".dark .theme-work {" contains it.)
  const out: Record<string, string> = {};
  let start = css.indexOf(block);
  expect(start, `block ${block} exists`).toBeGreaterThan(-1);
  while (start > -1) {
    const body = css.slice(start, css.indexOf("\n}", start));
    for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
      out[m[1]] = m[2];
    }
    start = mergeAll ? css.indexOf(block, start + block.length) : -1;
  }
  return out;
}

function luminance(hex: string): number {
  const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(":root {", true);
const dark = { ...light, ...tokens(".dark {", true) };

const TEXT_PAIRS: Array<[string, string]> = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["primary-foreground", "primary"],
  ["primary", "background"],
  ["primary", "card"],
  ["secondary-foreground", "secondary"],
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["accent-foreground", "accent"],
  ["destructive", "background"],
  ["destructive", "card"],
  ["destructive-foreground", "destructive"],
  ["success", "card"],
  ["warning", "card"],
  ["info", "card"],
];

describe.each([
  ["light (mitti)", light],
  ["dark (raat)", dark],
])("Swasth Aangan %s theme WCAG AA", (_name, t) => {
  it.each(TEXT_PAIRS)("%s on %s ≥ 4.5:1", (fg, bg) => {
    expect(t[fg], `--${fg} token`).toBeTruthy();
    expect(t[bg], `--${bg} token`).toBeTruthy();
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it("input border + focus ring ≥ 3:1 vs background + card (WCAG 1.4.11)", () => {
    expect(ratio(t.input, t.background)).toBeGreaterThanOrEqual(3);
    expect(ratio(t.input, t.card)).toBeGreaterThanOrEqual(3);
    expect(ratio(t.ring, t.background)).toBeGreaterThanOrEqual(3);
  });
});

// Work panels: नदी-बही light + रात Board dark (theme-work scope).
const workLight = { ...light, ...tokens(".theme-work {") };
const workDark = { ...dark, ...workLight, ...tokens(".dark .theme-work {") };

describe.each([
  ["work light (नदी-बही)", workLight],
  ["work dark (रात Board)", workDark],
])("%s WCAG AA", (_name, t) => {
  it.each(TEXT_PAIRS)("%s on %s ≥ 4.5:1", (fg, bg) => {
    expect(t[fg], `--${fg} token`).toBeTruthy();
    expect(t[bg], `--${bg} token`).toBeTruthy();
    expect(ratio(t[fg], t[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it("haldi-ink + status words readable on background/card", () => {
    for (const fg of ["haldi-ink", "success", "warning", "info", "destructive"]) {
      expect(ratio(t[fg], t.background), fg).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t[fg], t.card), fg).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("input border + focus ring ≥ 3:1 vs background", () => {
    expect(ratio(t.input, t.background)).toBeGreaterThanOrEqual(3);
    expect(ratio(t.ring, t.background)).toBeGreaterThanOrEqual(3);
  });
});

describe("नदी-बही correction: no book/register grid", () => {
  it("theme-work has no ruled paper, no dotted/dashed ledger rows", () => {
    const work = css.slice(css.indexOf("/* ---- Work panels")).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(work).not.toMatch(/repeating-linear-gradient/);
    // no dotted/dashed border values (the .border-dashed neutraliser is fine)
    expect(work).not.toMatch(/border[^:{}]*:\s*[^;]*(dotted|dashed)/);
    expect(work).toContain("--background: #faf7f0"); // premium warm ivory
    expect(work).toContain("--primary: #f2c14e"); // रात Board signal
  });
});

describe("brand primitives", () => {
  it("haldi is never body text on mitti (documented decorative-only)", () => {
    expect(ratio(light.haldi, light.mitti)).toBeLessThan(3);
    // …but haldi-ink is the readable form, and haldi reads on raat.
    expect(ratio(light["haldi-ink"], light.mitti)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light.haldi, light.raat)).toBeGreaterThanOrEqual(4.5);
  });

  it("no purple-gradient / glassmorphism regressions in globals", () => {
    // blur() stays banned outright. The one permitted backdrop-filter
    // is the prefers-reduced-transparency reset to `none` (audit
    // A-32) — any other value reintroduces glassmorphism in globals.
    expect(css).not.toMatch(/blur\(/);
    const declarations = css.match(/-?webkit-backdrop-filter\s*:[^;}]+|backdrop-filter\s*:[^;}]+/g) ?? [];
    expect(declarations.length).toBeGreaterThan(0);
    for (const d of declarations) {
      expect(d.replace(/\s+/g, " ").trim()).toMatch(/backdrop-filter: none !important$/);
    }
    expect(css).toContain("@media (prefers-reduced-transparency: reduce)");
  });
});

describe("field boundaries use --input, not the decorative hairline (audit A-12)", () => {
  // The token always passed ≥3:1; the bug was components outlining
  // fields with border-sw-hairline (#dce5da on white ≈1.3:1) while
  // comments claimed the --input ratio. Pin the actual classes.
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it.each([
    "src/components/ui/input.tsx",
    "src/components/app/auth/auth-chrome.tsx",
    "src/components/app/auth/email-otp.tsx",
    "src/components/app/auth/google-option.tsx",
    "src/app/(public)/home-sections-view.tsx",
    "src/app/(public)/public-directory.tsx",
    "src/app/(public)/catalogue-sections.tsx",
  ])("%s outlines its field/search with border-input", (file) => {
    expect(read(file)).toContain("border-input");
  });
  it("ui/input + auth input never use the hairline as field boundary", () => {
    expect(read("src/components/ui/input.tsx")).not.toContain("border-sw-hairline");
    const auth = read("src/components/app/auth/auth-chrome.tsx");
    const inputCls = auth.slice(auth.indexOf("authInputCls"), auth.indexOf("authPrimaryCls"));
    expect(inputCls).toContain("border-input");
    expect(inputCls).not.toContain("border-sw-hairline");
  });
});

describe("sw-* brand pairs actually shipped (re-audit 2B)", () => {
  // The semantic TEXT_PAIRS above never covered the sw-* utility
  // classes panels really use: PageHead text-sw-forest on the dark
  // field is 1.39:1 at the token level and only passed via the
  // .dark flip rules in globals-base.css. Pin both: light token
  // pairs, and the dark flip colours parsed out of the flip rules
  // themselves (so deleting/weakening a flip fails here).
  const flip = (selector: string): string => {
    const m = css.match(new RegExp(`\\.dark ${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{[^}]*?(#[0-9a-fA-F]{6})`));
    expect(m, `.dark ${selector} flip rule`).toBeTruthy();
    return m![1];
  };

  it.each([
    ["sw-forest", "sw-cream"],
    ["sw-forest", "sw-card"],
    ["sw-forest", "sw-mint"],
    ["sw-forest", "sw-sage"],
    ["sw-ink", "sw-cream"],
    ["sw-ink", "sw-card"],
    ["sw-muted", "sw-cream"],
    ["sw-muted", "sw-card"],
    ["sw-muted", "sw-mint"],
    ["sw-olive", "sw-cream"],
    ["sw-olive", "sw-card"],
    ["sw-cream", "sw-forest"],
    ["sw-cream", "sw-forest-deep"],
    ["sw-forest", "sw-lime"],
    ["sw-ink", "sw-lime"],
  ])("light %s on %s ≥ 4.5:1", (fg, bg) => {
    expect(ratio(light[fg], light[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it("dark flips keep forest/muted/olive text AA on dark surfaces", () => {
    const surfaces = [dark.background, dark.card, flip(".bg-sw-mint"), flip(".bg-sw-sage"), workDark.background, workDark.card];
    for (const fg of [flip(".text-sw-forest"), flip(".text-sw-muted"), flip(".text-sw-olive"), flip(".text-sw-ink")]) {
      for (const bg of surfaces) {
        expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // PageHead explicit dark pair + Button link dark pair.
    expect(ratio(light["sw-cream"], dark.background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light["sw-cream"], workDark.background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light["sw-lime"], dark.background)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(light["sw-lime"], dark.card)).toBeGreaterThanOrEqual(4.5);
    // Cream text on the lifted dark forest fill (primary buttons/pills).
    expect(ratio(light["sw-cream"], flip(".bg-sw-forest"))).toBeGreaterThanOrEqual(4.5);
  });

  it("PageHead + Button ghost/link carry explicit dark: pairs", () => {
    const head = readFileSync(join(process.cwd(), "src/components/design/panel-primitives.tsx"), "utf8");
    expect(head).toContain("text-sw-forest dark:text-sw-cream");
    const button = readFileSync(join(process.cwd(), "src/components/ui/button.tsx"), "utf8");
    expect(button).toMatch(/ghost: "[^"]*dark:text-sw-cream/);
    expect(button).toMatch(/link: "[^"]*dark:text-sw-lime/);
    for (const f of [
      "src/components/app/lab/orders.tsx",
      "src/components/app/lab/tests.tsx",
      "src/components/app/delivery/dashboard.tsx",
    ]) {
      expect(readFileSync(join(process.cwd(), f), "utf8"), f).toContain("dark:text-sw-cream");
    }
  });
});
