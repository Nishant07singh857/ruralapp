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

  it("store initialises English and forces it without explicit choice", () => {
    const src = readFileSync("src/store/app-store.ts", "utf8");
    expect(src).toContain("lang: 'en'");
    expect(src).toContain("version: 4");
    // migrate + merge both respect only an explicit toggle choice
    expect(src.match(/swasth-lang-chosen/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain("merged.lang = 'en'");
  });
});
