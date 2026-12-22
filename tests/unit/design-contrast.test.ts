import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Swasth Aangan contrast gate: parses the real hex tokens out of
 * globals-base.css and asserts WCAG AA for every text pair we ship.
 * If someone tweaks a token into illegibility, this fails — by design.
 */
const css = readFileSync(join(process.cwd(), "src/app/globals-base.css"), "utf8");

function tokens(block: string): Record<string, string> {
  const start = css.indexOf(block);
  expect(start, `block ${block} exists`).toBeGreaterThan(-1);
  const body = css.slice(start, css.indexOf("\n}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    out[m[1]] = m[2];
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

const light = tokens(":root {");
const dark = { ...light, ...tokens(".dark {") };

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
  ["sidebar-foreground", "sidebar"],
  ["sidebar-primary-foreground", "sidebar-primary"],
  ["sidebar-accent-foreground", "sidebar-accent"],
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

  it("input border + focus ring ≥ 3:1 vs background (WCAG 1.4.11)", () => {
    expect(ratio(t.input, t.background)).toBeGreaterThanOrEqual(3);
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
    expect(work).toContain("--background: #f7f8f1"); // showcase cream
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
    expect(css).not.toMatch(/backdrop-filter|blur\(/);
  });
});
