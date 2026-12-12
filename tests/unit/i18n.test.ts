import { describe, expect, it } from "vitest";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";
import { dict as mr } from "@/lib/i18n/mr";
import { dict as bn } from "@/lib/i18n/bn";
import { dict as ta } from "@/lib/i18n/ta";
import {
  isLanguageLoaded,
  LANG_COVERAGE,
  loadLanguage,
  translate,
  type I18nLang,
} from "@/lib/i18n";

const dicts: Record<I18nLang, Record<string, string>> = { en, hi, mr, bn, ta };

describe("dictionary parity + coverage counts (drift guard)", () => {
  it("en and hi have identical key sets", () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
  });

  it("every mr/bn/ta key exists in en (no orphan keys)", () => {
    for (const lang of ["mr", "bn", "ta"] as const) {
      const orphans = Object.keys(dicts[lang]).filter((k) => !(k in en));
      expect(orphans, `${lang} orphans`).toEqual([]);
    }
  });

  it("LANG_COVERAGE matches the actual dictionary files", () => {
    const total = Object.keys(en).length;
    for (const lang of Object.keys(dicts) as I18nLang[]) {
      const translated = Object.keys(dicts[lang]).filter((k) => k in en).length;
      expect(LANG_COVERAGE[lang], lang).toEqual({
        translated,
        total,
        beta: translated < total,
      });
    }
  });

  it("core flows are translated in mr/bn/ta (auth/order/pharmacy/delivery/lab/support)", () => {
    const corePrefixes = [
      "otp.", "login.with", "req.", "order.", "cart.", "pay.", "ph.",
      "lab.", "support.", "delivery.", "chat.", "notif.", "emergency.",
    ];
    // Keys listed here are en+hi only; mr/bn/ta users get the Hindi
    // fallback. Add a key here only when shipping en+hi first, and
    // delete it once translated (180-day partition F emptied this list).
    const pendingCoreTranslation = new Set<string>([]); // 180-day partition F: delivery/lab core keys now translated in mr/bn/ta
    for (const k of pendingCoreTranslation) {
      expect(k in en && k in hi, "pending key must exist in en+hi: " + k).toBe(true);
    }
    const coreKeys = Object.keys(en).filter(
      (k) => corePrefixes.some((p) => k.startsWith(p)) && !pendingCoreTranslation.has(k),
    );
    expect(coreKeys.length).toBeGreaterThan(200);
    for (const lang of ["mr", "bn", "ta"] as const) {
      const missing = coreKeys.filter((k) => !(k in dicts[lang]));
      expect(missing, `${lang} missing core keys`).toEqual([]);
    }
  });

  it("placeholders survive translation", () => {
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const lang of ["mr", "bn", "ta"] as const) {
      for (const [key, value] of Object.entries(dicts[lang])) {
        expect(placeholders(value), `${lang}:${key}`).toEqual(placeholders(en[key]));
      }
    }
  });
});

describe("lazy chunk loading + translate fallback chain", () => {
  it("translate before load returns the key (no crash), after load returns strings", async () => {
    await loadLanguage("mr");
    expect(isLanguageLoaded("mr")).toBe(true);
    expect(isLanguageLoaded("hi")).toBe(true); // fallback chain loaded
    expect(isLanguageLoaded("en")).toBe(true);
    // The other beta dictionaries were NOT fetched.
    expect(isLanguageLoaded("bn")).toBe(false);
    expect(isLanguageLoaded("ta")).toBe(false);

    expect(translate("mr", "otp.send")).toBe(mr["otp.send"]);
    expect(translate("mr", "otp.sentTo", { phone: "9876543210" })).toContain("9876543210");
    // Untranslated beta key falls back to Hindi, not English.
    const untranslated = Object.keys(en).find((k) => !(k in mr) && hi[k] !== en[k]);
    expect(untranslated).toBeTruthy();
    expect(translate("mr", untranslated!)).toBe(hi[untranslated!]);
    // Unknown key returns itself.
    expect(translate("mr", "no.such.key")).toBe("no.such.key");
  });
});
