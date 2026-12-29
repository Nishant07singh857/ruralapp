import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";
import { dict as mr } from "@/lib/i18n/mr";
import { dict as ur } from "@/lib/i18n/ur";
import { LANG_COVERAGE, loadLanguage, translate } from "@/lib/i18n";
import { legalEntityDetails } from "@/lib/legal-entity";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("item 24: beta fallback honours the Hindi promise", () => {
  it("betaNote promises Hindi in en+hi", () => {
    expect(en["lang.betaNote"]).toMatch(/Hindi/);
    expect(hi["lang.betaNote"]).toMatch(/हिंदी/);
  });

  it("untranslated beta keys fall back to Hindi, not silent English", async () => {
    await loadLanguage("mr");
    await loadLanguage("ur");
    for (const [lang, dict] of [["mr", mr], ["ur", ur]] as const) {
      const key = Object.keys(en).find(
        (k) => !(k in dict) && hi[k] !== en[k] && !k.startsWith("legal."),
      );
      expect(key, lang).toBeTruthy();
      expect(translate(lang, key!), lang).toBe(hi[key!]);
      expect(translate(lang, key!), lang).not.toBe(en[key!]);
    }
  });

  it("legal keys still forced Hindi for beta, en/hi keep their own", async () => {
    await loadLanguage("ur");
    expect(translate("ur", "legal.privacy.title")).toBe(hi["legal.privacy.title"]);
    expect(translate("en", "legal.privacy.title")).toBe(en["legal.privacy.title"]);
    expect(translate("hi", "legal.privacy.title")).toBe(hi["legal.privacy.title"]);
  });

  it("en/hi parity + coverage counts", () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
    expect(LANG_COVERAGE.en).toMatchObject({ translated: Object.keys(en).length, total: Object.keys(en).length });
    expect(LANG_COVERAGE.hi.total).toBe(Object.keys(en).length);
    expect(LANG_COVERAGE.mr.total).toBe(Object.keys(en).length);
  });
});

describe("item 24: Hindi legal text complete, not abridged", () => {
  it("no legal Hindi string is a truncation of the English meaning", () => {
    const short: string[] = [];
    for (const k of Object.keys(en).filter((k) => k.startsWith("legal.") && en[k].length > 60)) {
      if (hi[k].length / en[k].length < 0.6) short.push(`${k}:${(hi[k].length / en[k].length).toFixed(2)}`);
    }
    expect(short).toEqual([]);
  });

  it("previously abridged clauses carry the full meaning", () => {
    expect(hi["legal.terms.s1.p"]).toContain("दवा खोज");
    expect(hi["legal.terms.s1.p"]).toContain("लैब टेस्ट");
    expect(hi["legal.security.s3.b2"]).toContain("सहमति-प्राप्त मरीज़ रिकॉर्ड");
    expect(hi["legal.accessibility.s3.b4"]).toContain("टाइप नहीं कर सकते");
    expect(hi["legal.acceptableUse.s2.b4"]).toContain("प्रयास");
  });
});

describe("item 24: legal entity/grievance owner-published, no invented details", () => {
  it("no fake swasth.in mailbox or Bengaluru address in legal copy/UI", () => {
    for (const dict of [en, hi]) {
      for (const [k, v] of Object.entries(dict)) {
        if (k.startsWith("legal.")) expect(v, k).not.toMatch(/@swasth\.in|Bengaluru|बेंगलुरु/);
      }
    }
    const legalUi = read("src/components/app/common/legal.tsx");
    expect(legalUi).not.toMatch(/@swasth\.in/);
    expect(legalUi).toContain("legalEntityDetails");
    expect(legalUi).toContain("legal.entity.ownerToFill");
    expect(read("src/app/(public)/page-sections.tsx")).not.toMatch(/legal@swasth\.in/);
  });

  it("entity keys exist en+hi and carry the published NIRVYA details", () => {
    for (const k of ["legal.entity.title", "legal.entity.pending", "legal.entity.name",
      "legal.entity.address", "legal.entity.gstin", "legal.entity.grievance", "legal.entity.ownerToFill"]) {
      expect(en[k], k).toBeTruthy();
      expect(hi[k], k).toBeTruthy();
    }
    expect(en["legal.entity.pending"]).toContain("NIRVYA");
    expect(hi["legal.entity.pending"]).toContain("NIRVYA");
    expect(en["legal.privacy.s9.b3"]).toContain("support@nirvyatech.in");
  });

  it("legalEntityDetails defaults to the published NIRVYA details", () => {
    const empty = legalEntityDetails({});
    expect(empty.configured).toBe(true);
    expect(empty.missing).toHaveLength(0);
    expect(empty.entityName).toContain("NIRVYA");
    expect(empty.gstin).toBeNull();
    const full = legalEntityDetails({
      NEXT_PUBLIC_LEGAL_ENTITY_NAME: "Example Entity",
      NEXT_PUBLIC_LEGAL_REGISTERED_ADDRESS: "Example address",
      NEXT_PUBLIC_LEGAL_GSTIN: "00EXAMPLE0000Z5",
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME: "Example Officer",
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_EMAIL: "officer@example.invalid",
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_PHONE: "+91-0000000000",
      NEXT_PUBLIC_LEGAL_JURISDICTION: "Example City, India",
      NEXT_PUBLIC_LEGAL_SUPPORT_EMAIL: "support@example.invalid",
      NEXT_PUBLIC_LEGAL_SECURITY_EMAIL: "security@example.invalid",
      NEXT_PUBLIC_LEGAL_DOMAIN: "example.invalid",
      NEXT_PUBLIC_LEGAL_NOTICE_VERSION: "1.0",
      NEXT_PUBLIC_LEGAL_NOTICE_EFFECTIVE_DATE: "2027-01-15",
    });
    expect(full.configured).toBe(true);
    expect(full.missing).toEqual([]);
  });
});
