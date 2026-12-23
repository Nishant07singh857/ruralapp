import { describe, expect, it } from "vitest";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";
import { dict as as_ } from "@/lib/i18n/as";
import { loadLanguage, translatePlural } from "@/lib/i18n";
import {
  formatPaiseINR,
  pickPluralForm,
  pluralCategory,
} from "@/lib/i18n/format";

// Audit D-8 (no pluralization, "item(s)"/"1 bookings") + D-7 (counts and
// currency never localized). translatePlural resolves .one/.other forms
// via Intl.PluralRules; formatPaiseINR is the Intl currency display.

describe("pluralCategory / pickPluralForm", () => {
  it("en/hi/mr/bn/ta distinguish one vs other", () => {
    for (const lang of ["en", "hi", "mr", "bn", "ta"]) {
      expect(pluralCategory(lang, 1), lang).toBe("one");
      expect(pluralCategory(lang, 2), lang).toBe("other");
    }
    // CLDR: Hindi/Bengali treat 0 as "one" (0 वस्तु), English as "other".
    expect(pluralCategory("hi", 0)).toBe("one");
    expect(pluralCategory("bn", 0)).toBe("one");
    expect(pluralCategory("en", 0)).toBe("other");
  });
  it("pickPluralForm falls back to other", () => {
    expect(pickPluralForm("en", 1, { one: "item", other: "items" })).toBe("item");
    expect(pickPluralForm("en", 5, { one: "item", other: "items" })).toBe("items");
  });
});

describe("dictionary plural forms (en/hi parity)", () => {
  const PLURAL_KEYS = [
    "offline.pendingCount", "offline.attempts", "pat2.orders.itemsCount",
    "pat2.request.itemsCount", "pat2.request.responsesCount", "pat2.rx.itemsLine",
    "pat2.checkout.pharmacyOrders", "pro3.doc.patients.issuedLine",
    "pro3.doc.patients.noConsentNote", "pro3.pharm.itemCount",
    "asha.sync.pending", "asha.home.followupsDue", "asha.village.members",
    "asha.child.ageDays", "fix3.quarantineAlert", "fix3.redReferralAlert",
  ];
  it("every worst (s) key has .one/.other in en and hi, no (s) left in en", () => {
    for (const key of PLURAL_KEYS) {
      for (const suffix of [".one", ".other"]) {
        expect(en[key + suffix], `en ${key}${suffix}`).toBeTruthy();
        expect(hi[key + suffix], `hi ${key}${suffix}`).toBeTruthy();
      }
    }
    expect(Object.values(en).filter((v) => v.includes("(s)"))).toEqual([]);
    expect(Object.values(en).filter((v) => v.includes("(es)"))).toEqual([]);
  });
  it("Assamese ASHA pack carries its 8 plural keys (4 bases x one/other)", () => {
    for (const key of [
      "asha.sync.pending", "asha.home.followupsDue",
      "asha.village.members", "asha.child.ageDays",
    ]) {
      for (const suffix of [".one", ".other"]) {
        expect(as_[key + suffix], `as ${key}${suffix}`).toBeTruthy();
        expect(as_[key + suffix]).toMatch(/[\u0980-\u09FF]/); // Bengali-Assamese script
      }
    }
  });
  it("admin reconciliation mismatch(es) has one/other in en and hi", () => {
    for (const key of ["settle.admin.reconMismatches", "admin4.settlements.reconMismatches"]) {
      for (const suffix of [".one", ".other"]) {
        expect(en[key + suffix], `en ${key}${suffix}`).toContain("{count}");
        expect(hi[key + suffix], `hi ${key}${suffix}`).toContain("{count}");
      }
    }
  });
});

describe("translatePlural", () => {
  it("English one/other, Hindi one/other", async () => {
    await loadLanguage("hi");
    await loadLanguage("en");
    expect(translatePlural("en", "pat2.orders.itemsCount", 1)).toBe("1 item");
    expect(translatePlural("en", "pat2.orders.itemsCount", 3)).toBe("3 items");
    expect(translatePlural("hi", "pat2.orders.itemsCount", 1)).toBe("1 वस्तु");
    expect(translatePlural("hi", "pat2.orders.itemsCount", 3)).toBe("3 वस्तुएँ");
    expect(translatePlural("en", "offline.attempts", 1)).toBe("Tried 1 time");
    expect(translatePlural("en", "fix3.quarantineAlert", 1, { n: 1 })).toContain("1 cold-chain item is");
    expect(translatePlural("en", "fix3.quarantineAlert", 2, { n: 2 })).toContain("2 cold-chain items are");
  });
  it("legacy One suffix still resolves (lab bookings)", async () => {
    await loadLanguage("en");
    expect(translatePlural("en", "lab.todayBookingsValue", 1)).toBe("1 booking today");
    expect(translatePlural("en", "lab.todayBookingsValue", 4)).toBe("4 bookings today");
  });
  it("beta pack without plural forms falls back to Hindi forms, count localized", async () => {
    await loadLanguage("bn");
    // pat2.* is not in the bn pack: Hindi .other renders, digits in bn.
    const out = translatePlural("bn", "pat2.orders.itemsCount", 1234);
    expect(out).toContain("वस्तुएँ");
    expect(out).toMatch(/[০-৯]/); // Bengali digits, Indian grouping
  });
  it("admin mismatch plural renders one vs other", async () => {
    await loadLanguage("en");
    expect(translatePlural("en", "admin4.settlements.reconMismatches", 1)).toContain("1 reconciliation mismatch —");
    expect(translatePlural("en", "admin4.settlements.reconMismatches", 3)).toContain("3 reconciliation mismatches —");
  });
  it("Assamese ASHA plural renders Assamese, not Hindi fallback", async () => {
    await loadLanguage("as");
    const out = translatePlural("as", "asha.sync.pending", 1);
    expect(out).toContain("ছিংক");
    expect(out).not.toContain("सिंक");
  });
  it("extra vars pass through", async () => {
    await loadLanguage("en");
    expect(translatePlural("en", "pat2.rx.itemsLine", 1, { names: "ORS" })).toBe("1 item: ORS");
  });
});

describe("formatPaiseINR (Intl currency, paise in)", () => {
  it("whole rupees: no decimals, Indian grouping", () => {
    expect(formatPaiseINR("en", 25000)).toContain("250");
    expect(formatPaiseINR("en", 25000)).not.toContain(".00");
    expect(formatPaiseINR("en", 12345600)).toContain("1,23,456");
  });
  it("paise remainder: exactly two decimals", () => {
    expect(formatPaiseINR("en", 25050)).toContain("250.50");
    expect(formatPaiseINR("en", 99)).toContain("0.99");
  });
  it("negative and bigint", () => {
    expect(formatPaiseINR("en", -5000)).toMatch(/^-/);
    expect(formatPaiseINR("en", 10000n)).toContain("100");
  });
  it("digits follow the UI language", () => {
    expect(formatPaiseINR("bn", 25000)).toMatch(/[০-৯]/);
  });
});
