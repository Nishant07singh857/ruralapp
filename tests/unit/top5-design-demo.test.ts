import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Top-5 design demo gate (2026-12-29): motion timing, hero trust
 * strip, footer watermark/language, leaf+plus icon, OG card. */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("top5 design demo", () => {
  it("motion stays 150-250ms with reduced-motion guard", () => {
    const css = read("src/app/globals-base.css");
    expect(css).toContain("sw-nav-pop 220ms");
    expect(css).toContain("sw-tick-circle 240ms");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\n  \.sw-nav-pop/);
  });
  it("hero has one action plus trust marks", () => {
    const hero = read("src/app/(public)/home-sections-view.tsx");
    expect(hero).toContain("pub.trust.licence");
    expect(hero).toContain("pub.trust.rx");
  });
  it("footer keeps legal/112 and adds language + watermark", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    expect(chrome).toContain('href="tel:112"');
    expect(chrome).toContain("text-white/[0.07]");
  });
  it("icon and OG assets exist and are non-trivial", () => {
    expect(read("public/icons/icon.svg")).toContain("#0B3B36");
    expect(statSync(join(process.cwd(), "public/og-image.png")).size).toBeGreaterThan(10000);
    expect(statSync(join(process.cwd(), "public/icons/icon-512.png")).size).toBeGreaterThan(5000);
  });
});
