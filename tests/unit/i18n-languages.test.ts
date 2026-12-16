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
import {
  CORE_KEYS,
  ENABLED_LANGUAGES,
  LANGUAGE_REGISTRY,
  bcp47ForLang,
  dirForLang,
  formatCurrencyINR,
  formatDate,
  formatNumber,
  isEnabledLang,
  isHumanReviewKey,
  isLanguageLoaded,
  loadLanguage,
  translate,
  voiceLocaleForLang,
  type I18nLang,
} from "@/lib/i18n";

const dicts: Record<I18nLang, Record<string, string>> = {
  hi, en, mr, bn, ta, te, kn, ml, gu, pa, or, as: as_, ur,
};
const ENABLED_CODES: I18nLang[] = [
  "hi", "en", "mr", "bn", "ta", "te", "kn", "ml", "gu", "pa", "or", "as", "ur",
];

describe("language registry completeness (22 scheduled + English)", () => {
  it("registers all 22 Eighth-Schedule languages plus English", () => {
    const scheduled = LANGUAGE_REGISTRY.filter((l) => l.scheduled);
    expect(scheduled).toHaveLength(22);
    expect(LANGUAGE_REGISTRY).toHaveLength(23);
    const codes = LANGUAGE_REGISTRY.map((l) => l.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of [
      "as", "bn", "brx", "doi", "gu", "hi", "kn", "ks", "kok", "mai", "ml",
      "mni", "mr", "ne", "or", "pa", "sa", "sat", "sd", "ta", "te", "ur",
    ]) {
      expect(codes, code).toContain(code);
    }
  });

  it("exactly the 13 shipped languages are enabled, each fully described", () => {
    expect(ENABLED_LANGUAGES.map((l) => l.code).sort()).toEqual([...ENABLED_CODES].sort());
    for (const info of LANGUAGE_REGISTRY) {
      expect(info.nativeName.length, info.code).toBeGreaterThan(0);
      expect(info.englishName.length, info.code).toBeGreaterThan(0);
      expect(info.glyph.length, info.code).toBeGreaterThan(0);
      expect(info.bcp47, info.code).toMatch(/^[a-z]{2,3}-IN$/);
      expect(["ltr", "rtl"], info.code).toContain(info.dir);
    }
    for (const info of ENABLED_LANGUAGES) {
      expect(info.voiceLocale, info.code).toBeTruthy();
      expect(isEnabledLang(info.code)).toBe(true);
    }
    expect(isEnabledLang("brx")).toBe(false);
    expect(isEnabledLang("xx")).toBe(false);
  });

  it("native-script names are present for the zero-learning picker", () => {
    const byCode = Object.fromEntries(LANGUAGE_REGISTRY.map((l) => [l.code, l.nativeName]));
    expect(byCode.hi).toBe("हिन्दी");
    expect(byCode.bn).toBe("বাংলা");
    expect(byCode.ta).toBe("தமிழ்");
    expect(byCode.te).toBe("తెలుగు");
    expect(byCode.kn).toBe("ಕನ್ನಡ");
    expect(byCode.ml).toBe("മലയാളം");
    expect(byCode.gu).toBe("ગુજરાતી");
    expect(byCode.pa).toBe("ਪੰਜਾਬੀ");
    expect(byCode.or).toBe("ଓଡ଼ିଆ");
    expect(byCode.as).toBe("অসমীয়া");
    expect(byCode.ur).toBe("اردو");
  });
});

describe("core patient strings: 100% in every enabled language", () => {
  it("core set is substantial and every core key exists in en+hi", () => {
    expect(CORE_KEYS.length).toBeGreaterThanOrEqual(250);
    for (const key of CORE_KEYS) {
      expect(en[key], `en:${key}`).toBeTruthy();
      expect(hi[key], `hi:${key}`).toBeTruthy();
      // Legal text is never part of the machine-translated core set.
      expect(isHumanReviewKey(key), key).toBe(false);
    }
  });

  it("every enabled pack translates 100% of core keys (non-empty)", () => {
    for (const lang of ENABLED_CODES) {
      const missing = CORE_KEYS.filter((k) => !dicts[lang][k]?.trim());
      expect(missing, `${lang} missing core keys`).toEqual([]);
    }
  });

  it("no beta pack contains legal keys; new packs contain no human-review keys", () => {
    for (const lang of ENABLED_CODES) {
      if (lang === "hi" || lang === "en") continue;
      const legal = Object.keys(dicts[lang]).filter((k) => k.startsWith("legal."));
      expect(legal, `${lang} must not machine-translate legal keys`).toEqual([]);
    }
    // mr/bn/ta privacy.* shipped in earlier phases (human-review
    // verification flagged); the 8 new machine-drafted packs must not
    // add any human-review key — Hindi fallback only there.
    for (const lang of ["te", "kn", "ml", "gu", "pa", "or", "as", "ur"] as const) {
      const review = Object.keys(dicts[lang]).filter((k) => isHumanReviewKey(k));
      expect(review, `${lang} human-review keys`).toEqual([]);
    }
  });
});

describe("direction / RTL", () => {
  it("Urdu (and future Kashmiri/Sindhi) are RTL, the rest LTR", () => {
    expect(dirForLang("ur")).toBe("rtl");
    expect(dirForLang("ks")).toBe("rtl");
    expect(dirForLang("sd")).toBe("rtl");
    for (const code of ENABLED_CODES.filter((c) => c !== "ur")) {
      expect(dirForLang(code), code).toBe("ltr");
    }
    expect(dirForLang("unknown")).toBe("ltr");
  });

  it("voice locales resolve per language with Hindi fallback", () => {
    expect(voiceLocaleForLang("ur")).toBe("ur-IN");
    expect(voiceLocaleForLang("te")).toBe("te-IN");
    expect(voiceLocaleForLang("brx")).toBe("hi-IN");
    expect(bcp47ForLang("ml")).toBe("ml-IN");
  });
});

describe("fallback chain + legal Hindi rule + lazy loading", () => {
  it("loads only the chosen pack (+ hi/en fallback), legal stays Hindi", async () => {
    await loadLanguage("ur");
    expect(isLanguageLoaded("ur")).toBe(true);
    expect(isLanguageLoaded("hi")).toBe(true);
    expect(isLanguageLoaded("en")).toBe(true);
    // No other language pack was fetched.
    for (const code of ["mr", "bn", "ta", "te", "kn", "ml", "gu", "pa", "or", "as"] as const) {
      expect(isLanguageLoaded(code), code).toBe(false);
    }

    // Core string in Urdu.
    expect(translate("ur", "nav.home")).toBe(ur["nav.home"]);
    expect(translate("ur", "otp.sentTo", { phone: "9876543210" })).toContain("9876543210");

    // Non-core untranslated string falls back to Hindi, not English.
    const untranslated = Object.keys(en).find(
      (k) => !(k in ur) && !isHumanReviewKey(k) && hi[k] !== en[k],
    );
    expect(untranslated).toBeTruthy();
    expect(translate("ur", untranslated!)).toBe(hi[untranslated!]); // Hindi fallback (betaNote promise, item 24)

    // Legal keys always show Hindi for beta languages.
    const legalKey = Object.keys(en).find((k) => k.startsWith("legal.") && hi[k] !== en[k]);
    expect(legalKey).toBeTruthy();
    expect(translate("ur", legalKey!)).toBe(hi[legalKey!]);
    expect(translate("hi", legalKey!)).toBe(hi[legalKey!]);
    expect(translate("en", legalKey!)).toBe(en[legalKey!]);

    // Unknown key returns itself.
    expect(translate("ur", "no.such.key")).toBe("no.such.key");
  });
});

describe("Intl number/date/currency formatting per language", () => {
  it("formats with the registry BCP-47 locale", () => {
    // Indian digit grouping via *-IN locales.
    expect(formatNumber("hi", 123456)).toBe(new Intl.NumberFormat("hi-IN").format(123456));
    expect(formatNumber("en", 123456)).toContain("1,23,456");
    expect(formatCurrencyINR("ta", 250)).toContain("250");
    const d = new Date("2026-12-12T10:00:00+05:30");
    expect(formatDate("ur", d)).toBe(
      new Intl.DateTimeFormat("ur-IN", { day: "numeric", month: "short", year: "numeric" }).format(d),
    );
    expect(formatDate("te", d).length).toBeGreaterThan(0);
  });
});
