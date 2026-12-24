import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// Specialist A (public site design/UX), 2026-12-24: pins for the
// live-audit fixes that must not regress.
describe("public chrome persists across navigations", () => {
  it("header/footer/main live in the (public) layout, not per page", () => {
    const layout = read("src/app/(public)/layout.tsx");
    expect(layout).toContain("<PublicHeader />");
    expect(layout).toContain("<PublicFooter />");
    expect(layout).toContain('id="main-content"');
    const shell = read("src/app/(public)/_components.tsx");
    expect(shell).not.toContain("<PublicHeader />");
  });

  it("language selector is in the public header (signed-out)", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    expect(chrome.match(/<LanguageMenu/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("loading skeleton fills main only, no fake chrome", () => {
    const loading = read("src/app/(public)/loading.tsx");
    expect(loading).not.toContain("PublicRouteSkeleton");
    expect(loading).toContain("sw-skeleton");
  });
});

describe("FAQ is single-open", () => {
  it("details items share an exclusive name group", () => {
    const src = read("src/app/(public)/_components.tsx");
    expect(src).toContain("name={group}");
  });
});

describe("legal pages render the full document inline", () => {
  const src = read("src/app/(public)/legal/[page]/legal-route-client.tsx");
  it("document body in the page, no dialog/spinner/redirect", () => {
    // Re-audit 2026-12-24: dialog-over-index left Terms/Privacy with
    // no document body. The page itself now carries the full text.
    expect(src).toContain("LegalDocument");
    expect(src).not.toContain("LegalDialog");
    expect(src).not.toContain("Loader2");
    expect(src).not.toContain("router.push");
  });
  it("footer legal order matches the legal index order", () => {
    const chrome = read("src/app/(public)/public-chrome.tsx");
    const order = ["privacy", "terms", "refund", "shipping", "disclaimer", "accessibility", "cookie", "acceptable-use", "security", "responsible-disclosure"];
    const positions = order.map((p) => chrome.indexOf(`/legal/${p}`));
    expect(positions.every((v) => v >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});

describe("public search UX", () => {
  it("directory search has clear button, suggestions and empty-state CTA", () => {
    const src = read("src/app/(public)/public-directory.tsx");
    expect(src).toContain("clearSearch");
    expect(src).toContain("<datalist");
    expect(src).toContain("/app/requests/new");
    expect(src).toContain("partner-apply?role=");
  });
  it("catalogue search has clear button and suggestions", () => {
    const src = read("src/app/(public)/catalogue-sections.tsx");
    expect(src).toContain("clearSearch");
    expect(src).toContain("<datalist");
  });
});

describe("dark-mode contrast on public pages", () => {
  it("no bg-white surfaces that flip text to cream in dark mode", () => {
    for (const f of [
      "src/app/(public)/home-sections-view.tsx",
      "src/app/(public)/page-sections-view.tsx",
      "src/app/(public)/catalogue-sections.tsx",
      "src/app/(public)/legal/[page]/legal-route-client.tsx",
    ]) {
      expect(read(f), f).not.toMatch(/bg-white(?![/\w-])/);
    }
  });
});
