import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Top-5 design gate (2026-12-29): owner approved laptop first,
 * then "mobile me bhi kar do" — every pick now applies on both:
 * motion, hero trust, footer language+watermark, leaf+plus icon,
 * WhatsApp OG card. No >=1024px gating may creep back. */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("top5 design laptop + mobile", () => {
  it("motion 150-250ms, reduced-motion guard, not width-gated", () => {
    const css = read("src/app/globals-base.css");
    expect(css).toContain("sw-nav-pop 220ms");
    expect(css).toContain("sw-tick-circle 240ms");
    expect(css).not.toContain("@media (min-width: 1024px) {\n[data-slot=\"sheet-overlay\"]");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.sw-nav-pop/);
  });
  it("hero trust marks visible on mobile and laptop", () => {
    const hero = read("src/app/(public)/home-sections-view.tsx");
    expect(hero).toContain('className="mt-4 flex max-w-lg flex-wrap gap-2"');
    expect(hero).toContain("pub.trust.licence");
    expect(hero).toContain("pub.trust.rx");
  });
  it("footer language + watermark on both, legal/112 kept", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    expect(chrome).toContain('href="tel:112"');
    expect(chrome).not.toContain("hidden shrink-0 min-[1024px]:block");
    expect(chrome).toContain("text-white/[0.07]");
    expect(chrome).not.toContain("hidden select-none text-center min-[1024px]:block");
  });
  it("bottom-nav pop on mobile and desktop rail", () => {
    const sidebar = read("src/components/app/layout/sidebar.tsx");
    const mobile = sidebar.slice(sidebar.indexOf("export function MobileNav"));
    expect(mobile).toContain("sw-nav-pop");
    expect(sidebar.slice(0, sidebar.indexOf("export function MobileNav"))).toContain("sw-nav-pop");
  });
  it("success tick on checkout toast at every width", () => {
    const checkout = read("src/components/app/patient/checkout.tsx");
    expect(checkout).toContain("SuccessTick");
    expect(checkout).not.toContain("matchMedia('(min-width: 1024px)')");
  });
  it("leaf+plus icon and OG card assets shipped (logo == PWA icon)", () => {
    expect(read("public/icons/icon.svg")).toContain("#0B3B36");
    expect(read("public/logo.svg")).toBe(read("public/icons/icon.svg"));
    expect(statSync(join(process.cwd(), "public/og-image.png")).size).toBeGreaterThan(10000);
    expect(statSync(join(process.cwd(), "public/icons/icon-512.png")).size).toBeGreaterThan(5000);
  });
});
