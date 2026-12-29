import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Top-5 design gate (2026-12-29): owner approved LAPTOP ONLY,
 * mobile held. Every new visual must be gated >=1024px; phone
 * rendering and mobile assets (PWA icons, OG) stay as before. */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("top5 design laptop-only", () => {
  it("motion 150-250ms, reduced-motion guard, inside min-width 1024", () => {
    const css = read("src/app/globals-base.css");
    const gate = css.indexOf("@media (min-width: 1024px) {\n[data-slot=\"sheet-overlay\"]");
    expect(gate).toBeGreaterThan(-1);
    expect(css.indexOf("sw-nav-pop 220ms")).toBeGreaterThan(gate);
    expect(css.indexOf("sw-tick-circle 240ms")).toBeGreaterThan(gate);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.sw-nav-pop/);
  });
  it("hero trust marks hidden below laptop", () => {
    const hero = read("src/app/(public)/home-sections-view.tsx");
    expect(hero).toContain("hidden max-w-lg flex-wrap gap-2 min-[1024px]:flex");
    expect(hero).toContain("pub.trust.licence");
  });
  it("footer language + watermark laptop only, legal/112 kept", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    expect(chrome).toContain('href="tel:112"');
    expect(chrome).toContain("hidden shrink-0 min-[1024px]:block");
    expect(chrome).toContain("hidden select-none text-center min-[1024px]:block");
  });
  it("mobile bottom nav untouched, desktop rail gets the pop", () => {
    const sidebar = read("src/components/app/layout/sidebar.tsx");
    const mobile = sidebar.slice(sidebar.indexOf("export function MobileNav"));
    expect(mobile).not.toContain("sw-nav-pop");
    expect(sidebar.slice(0, sidebar.indexOf("export function MobileNav"))).toContain("sw-nav-pop");
  });
  it("success tick only on laptop checkout toast", () => {
    const checkout = read("src/components/app/patient/checkout.tsx");
    expect(checkout).toContain("matchMedia('(min-width: 1024px)')");
  });
  it("icon + OG held back whole (single-mark rule: logo == PWA icon)", () => {
    // Held for mobile approval: old small assets stay small.
    expect(statSync(join(process.cwd(), "public/icons/icon-512.png")).size).toBeLessThan(5000);
    expect(statSync(join(process.cwd(), "public/og-image.png")).size).toBeLessThan(40000);
  });
});
