import { describe, expect, it } from "vitest";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";
import { dict as mr } from "@/lib/i18n/mr";
import { dict as bn } from "@/lib/i18n/bn";
import { dict as ta } from "@/lib/i18n/ta";
import { dict as te } from "@/lib/i18n/te";
import { dict as kn } from "@/lib/i18n/kn";
import { dict as ml } from "@/lib/i18n/ml";
import { dict as gu } from "@/lib/i18n/gu";
import { dict as pa } from "@/lib/i18n/pa";
import { dict as or } from "@/lib/i18n/or";
import { dict as as_ } from "@/lib/i18n/as";
import { dict as ur } from "@/lib/i18n/ur";
import { values as hiValues } from "@/lib/i18n/compact/hi";
import { values as mrValues } from "@/lib/i18n/compact/mr";
import { values as bnValues } from "@/lib/i18n/compact/bn";
import { values as taValues } from "@/lib/i18n/compact/ta";
import { values as teValues } from "@/lib/i18n/compact/te";
import { values as knValues } from "@/lib/i18n/compact/kn";
import { values as mlValues } from "@/lib/i18n/compact/ml";
import { values as guValues } from "@/lib/i18n/compact/gu";
import { values as paValues } from "@/lib/i18n/compact/pa";
import { values as orValues } from "@/lib/i18n/compact/or";
import { values as asValues } from "@/lib/i18n/compact/as";
import { values as urValues } from "@/lib/i18n/compact/ur";
import { decodeCompactDict } from "@/lib/i18n/compact-decode";
import { loadLanguage, translate } from "@/lib/i18n";

// Audit item 43: runtime loads the GENERATED values-only packs
// (src/lib/i18n/compact/*). This guard fails if a source pack was
// edited without `bun run i18n:compact`, so stale strings cannot ship.
const packs: Record<string, { source: Record<string, string>; values: string }> = {
  hi: { source: hi, values: hiValues },
  mr: { source: mr, values: mrValues },
  bn: { source: bn, values: bnValues },
  ta: { source: ta, values: taValues },
  te: { source: te, values: teValues },
  kn: { source: kn, values: knValues },
  ml: { source: ml, values: mlValues },
  gu: { source: gu, values: guValues },
  pa: { source: pa, values: paValues },
  or: { source: or, values: orValues },
  as: { source: as_, values: asValues },
  ur: { source: ur, values: urValues },
};

describe("compact dictionary packs match source packs (drift guard)", () => {
  const enKeys = Object.keys(en);
  for (const [lang, { source, values }] of Object.entries(packs)) {
    it(`${lang}: decoded compact == source dict`, () => {
      expect(decodeCompactDict(values, enKeys)).toEqual(source);
    });
  }

  it("empty-string translation survives the round trip", () => {
    expect(decodeCompactDict(hiValues, enKeys)["login.password.hint"]).toBe("");
  });

  it("loadLanguage('hi') serves Hindi strings via the compact chunk", async () => {
    await loadLanguage("hi");
    expect(translate("hi", "common.search")).toBe(hi["common.search"]);
    expect(translate("hi", "app.tagline")).toBe(hi["app.tagline"]);
  });

  it("loadLanguage('mr') falls back mr -> hi for untranslated keys", async () => {
    await loadLanguage("mr");
    expect(translate("mr", "common.search")).toBe(mr["common.search"]);
    const untranslated = enKeys.find((k) => !(k in mr) && hi[k]);
    expect(untranslated).toBeTruthy();
    expect(translate("mr", untranslated!)).toBe(hi[untranslated!]);
  });
});
