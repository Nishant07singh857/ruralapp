import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { PUBLIC_PATHS } from "@/lib/routes";

// Audit D-12: /labs was missing from the sitemap and blocked by the
// prefix disallow `/lab`. Batch C also aligned SEO metadata/JSON-LD
// with Batch A's catalogue+request honesty (no live-stock/near-you
// promise in search snippets either).

const root = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

/** Longest-match robots evaluation (Google semantics, $ = exact end). */
function isAllowed(urlPath: string): boolean {
  const rule = (robots().rules as Array<{ allow?: string[]; disallow?: string[] }>)[0];
  let best: { len: number; ok: boolean } | null = null;
  for (const a of rule.allow ?? []) {
    if (urlPath.startsWith(a) && (!best || a.length > best.len)) {
      best = { len: a.length, ok: true };
    }
  }
  for (const d of rule.disallow ?? []) {
    const exact = d.endsWith("$");
    const pat = exact ? d.slice(0, -1) : d;
    const hit = exact ? urlPath === pat : urlPath.startsWith(pat);
    if (hit && (!best || pat.length >= best.len)) best = { len: pat.length, ok: false };
  }
  return best ? best.ok : true;
}

describe("SEO robots/sitemap (audit D-12)", () => {
  it("/labs is in PUBLIC_PATHS and the sitemap", async () => {
    expect(PUBLIC_PATHS).toContain("/labs");
    // Sitemap is async now (medicine slugs from DB, audit D-13); with
    // no DB in the test env it must degrade to the static census.
    const urls = (await sitemap()).map((e) => new URL(e.url).pathname);
    expect(urls).toContain("/labs");
    for (const p of PUBLIC_PATHS) {
      expect(urls, p).toContain(p === "/" ? "/" : p);
    }
  });

  it("public pages crawlable, panels/auth/api blocked", () => {
    for (const p of ["/", "/medicines", "/medicines/all", "/pharmacies",
      "/doctors", "/labs", "/help", "/accessibility", "/legal/privacy"]) {
      expect(isAllowed(p), p).toBe(true);
    }
    for (const p of ["/lab", "/lab/tests", "/doctor", "/pharmacy", "/asha",
      "/partner-apply", "/app", "/app/orders", "/admin", "/api/v1/health",
      "/login", "/register"]) {
      expect(isAllowed(p), p).toBe(false);
    }
  });

  it("home + medicines SEO copy is catalogue+request honest", () => {
    for (const f of ["src/app/(public)/page.tsx", "src/app/(public)/medicines/page.tsx"]) {
      const src = read(f);
      expect(src, f).not.toMatch(/verified pharmacy near you|see stock|shows stock|stock, price/);
      expect(src, f).toMatch(/catalogue/);
      expect(src, f).toMatch(/send (one )?request/);
    }
  });
});

describe("SEO P2 basics (audit D-13/D-14/D-15)", () => {
  it("public metadata: OG image survives, hi_IN alternate, no fake hreflang", async () => {
    const { publicMetadata } = await import("@/app/(public)/_components");
    const md = publicMetadata({ title: "Labs", description: "d", path: "/labs" });
    const og = md.openGraph as { alternateLocale?: string[]; images?: unknown[] };
    expect(og.alternateLocale).toContain("hi_IN");
    expect(og.images?.length).toBeGreaterThan(0);
    const tw = md.twitter as { card?: string; images?: unknown[] };
    expect(tw.card).toBe("summary_large_image");
    expect(tw.images?.length).toBeGreaterThan(0);
    // No locale URLs exist, so hreflang must NOT be claimed.
    expect((md.alternates as { languages?: unknown })?.languages).toBeUndefined();
  });

  it("home emits exactly one FAQPage JSON-LD (no duplicate Hindi block)", () => {
    const src = read("src/app/(public)/page.tsx");
    expect(src.match(/faqJsonLd\(/g)).toHaveLength(1);
    expect(src).toContain("SearchAction");
    expect(src).not.toMatch(/aggregateRating|ratingValue/);
  });

  it("sitemap includes medicine slugs from the catalogue source, fail-soft", () => {
    const src = read("src/app/sitemap.ts");
    expect(src).toContain("fetchMedicineSitemapEntries");
    expect(src).toContain("catch");
    const server = read("src/lib/generic-substitutes-server.ts");
    expect(server).toContain("scheduleClass !== 'X'");
    expect(server).toContain("composition: { not: null }");
  });
});
