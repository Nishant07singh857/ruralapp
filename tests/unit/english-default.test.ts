import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_LANG, firstVisitLang } from "@/lib/i18n";

// Owner rule (2026-12-24): "default English rahega" — first visit
// always opens in English, whatever the browser language. This
// reverses the audit-P0 Hindi-browser auto-default. The language
// selector stays visible so Hindi can be chosen manually, and an
// explicit choice persists (swasth-lang-chosen).
describe("English default on first load", () => {
  it("DEFAULT_LANG is English", () => {
    expect(DEFAULT_LANG).toBe("en");
  });

  it("firstVisitLang is English even for a Hindi browser", () => {
    expect(firstVisitLang(["hi-IN", "hi"])).toBe("en");
    expect(firstVisitLang(["hi"])).toBe("en");
    expect(firstVisitLang(["en-IN"])).toBe("en");
    expect(firstVisitLang([])).toBe("en");
    expect(firstVisitLang(undefined)).toBe("en");
  });

  it("store respects explicit choice, else English default", () => {
    const src = readFileSync("src/store/app-store.ts", "utf8");
    expect(src).toContain("lang: 'en'");
    expect(src).toContain("firstVisitLang");
    expect(src.match(/swasth-lang-chosen/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it("no surface auto-switches from the browser language", () => {
    for (const file of [
      "src/lib/i18n.ts",
      "src/app/layout.tsx",
      "src/lib/friendly-error.ts",
      "src/components/app/common/html-lang-sync.tsx",
      "src/store/app-store.ts",
    ]) {
      const src = readFileSync(file, "utf8");
      // navigator.languages may still be passed to firstVisitLang
      // (which ignores it), but nothing may branch on a Hindi
      // browser language to pick the UI language.
      expect(src, file).not.toMatch(/startsWith\(['"]hi['"]\)|indexOf\(['"]hi['"]\)/);
    }
  });
});
