import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_LANG } from "@/lib/i18n";

// Papa: app/web open in English; language toggle selects any language.
// Regression: older builds persisted lang:'hi' before any explicit
// choice, and the v3 migration never corrected those visitors.
describe("English default on first load", () => {
  it("DEFAULT_LANG is English", () => {
    expect(DEFAULT_LANG).toBe("en");
  });

  it("store respects explicit choice, else first-visit browser language", () => {
    const src = readFileSync("src/store/app-store.ts", "utf8");
    expect(src).toContain("lang: 'en'");
    // Audit P0: Hindi-first app must not open English-only with no
    // selector; without an explicit choice the browser language wins
    // (Hindi browser -> Hindi, otherwise English default).
    expect(src).toContain("firstVisitLang");
    expect(src.match(/swasth-lang-chosen/g)?.length).toBeGreaterThanOrEqual(1);
  });
});
