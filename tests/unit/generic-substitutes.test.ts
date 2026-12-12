import { describe, expect, it } from "vitest";
import {
  assessSubstitution,
  findSubstitutes,
  medicineIdFromSlug,
  medicineSlug,
  normalizeComposition,
  normalizeForm,
  normalizeStrength,
  toPublicMedicine,
  type SubstitutableMedicine,
} from "@/lib/generic-substitutes";

// Generic substitutes: equivalence ONLY on same composition+strength+form,
// Schedule X excluded, H/H1 flagged for pharmacist + verified Rx, missing
// catalogue data fails closed, savings only for identical pack size.

const base: SubstitutableMedicine = {
  id: "med-source-1",
  name: "BrandPara",
  genericName: "Paracetamol",
  composition: "Paracetamol",
  manufacturer: "BrandCo",
  strength: "500mg",
  form: "tablet",
  packSize: "10 tablets",
  prescriptionRequired: false,
  schedule: "OTC",
  mrp: 3000n, // ₹30
};

function med(overrides: Partial<SubstitutableMedicine>): SubstitutableMedicine {
  return { ...base, id: "med-other-1", name: "OtherPara", ...overrides };
}

describe("normalisation", () => {
  it("normalises strength units (0.5g == 500mg)", () => {
    expect(normalizeStrength("500 mg")).toBe("500mg");
    expect(normalizeStrength("0.5g")).toBe("500mg");
    expect(normalizeStrength("500mcg")).toBe("500mcg");
    expect(normalizeStrength("no strength")).toBeNull();
    expect(normalizeStrength(null)).toBeNull();
  });

  it("normalises composition ingredient sets order-insensitively", () => {
    const a = normalizeComposition("Paracetamol 500mg + Caffeine 65mg");
    const b = normalizeComposition("caffeine, paracetamol");
    expect(a?.key).toBe(b?.key);
    expect(a?.embeddedStrength).toBe("500mg/65mg");
    expect(normalizeComposition("")).toBeNull();
    expect(normalizeComposition(null)).toBeNull();
  });

  it("maps form synonyms but never merges different forms", () => {
    expect(normalizeForm("Tab")).toBe("tablet");
    expect(normalizeForm("capsules")).toBe("capsule");
    expect(normalizeForm("syrup")).not.toBe(normalizeForm("suspension"));
    expect(normalizeForm("cream")).not.toBe(normalizeForm("ointment"));
    expect(normalizeForm(null)).toBeNull();
  });
});

describe("assessSubstitution", () => {
  it("equivalent on same composition+strength+form", () => {
    const result = assessSubstitution(base, med({ composition: "paracetamol 500mg" }));
    expect(result.equivalent).toBe(true);
    expect(result.neverAutoSubstitute).toBe(true);
    expect(result.requiresPharmacistConfirmation).toBe(false);
  });

  it("strength embedded in composition counts when field is missing", () => {
    const source = med({ id: "a", strength: null, composition: "Paracetamol 500mg" });
    const candidate = med({ id: "b", strength: "0.5g", composition: "Paracetamol" });
    expect(assessSubstitution(source, candidate).equivalent).toBe(true);
  });

  it("different strength is NOT equivalent", () => {
    const result = assessSubstitution(base, med({ strength: "650mg" }));
    expect(result.equivalent).toBe(false);
    expect(result.reasons).toContain("DIFFERENT_STRENGTH");
  });

  it("different form is NOT equivalent (tablet vs capsule/syrup)", () => {
    expect(assessSubstitution(base, med({ form: "capsule" })).reasons).toContain("DIFFERENT_FORM");
    expect(assessSubstitution(base, med({ form: "syrup" })).equivalent).toBe(false);
  });

  it("different or missing composition fails closed", () => {
    expect(assessSubstitution(base, med({ composition: "Ibuprofen" })).reasons).toContain(
      "DIFFERENT_COMPOSITION",
    );
    expect(assessSubstitution(base, med({ composition: null })).reasons).toContain(
      "MISSING_COMPOSITION",
    );
    expect(assessSubstitution(med({ composition: null }), base).equivalent).toBe(false);
  });

  it("missing strength/form fails closed", () => {
    expect(
      assessSubstitution(base, med({ strength: null, composition: "Paracetamol" })).reasons,
    ).toContain("MISSING_STRENGTH");
    expect(assessSubstitution(base, med({ form: null })).reasons).toContain("MISSING_FORM");
  });

  it("Schedule X is excluded on either side", () => {
    const x = med({ schedule: "Schedule X", prescriptionRequired: true });
    expect(assessSubstitution(base, x).reasons).toContain("SCHEDULE_X_EXCLUDED");
    expect(assessSubstitution(x, base).equivalent).toBe(false);
  });

  it("Schedule H/H1 require prescription + pharmacist confirmation", () => {
    const h = assessSubstitution(base, med({ schedule: "H", prescriptionRequired: true }));
    expect(h.equivalent).toBe(true);
    expect(h.requiresPrescription).toBe(true);
    expect(h.requiresPharmacistConfirmation).toBe(true);
    expect(h.dispensingRegisterRequired).toBe(false);

    const h1 = assessSubstitution(base, med({ schedule: "H1", prescriptionRequired: true }));
    expect(h1.scheduleClass).toBe("H1");
    expect(h1.dispensingRegisterRequired).toBe(true);
  });

  it("Rx-required with unknown schedule fails closed as H", () => {
    const result = assessSubstitution(base, med({ schedule: null, prescriptionRequired: true }));
    expect(result.scheduleClass).toBe("H");
    expect(result.requiresPharmacistConfirmation).toBe(true);
  });

  it("same medicine is not its own substitute", () => {
    expect(assessSubstitution(base, { ...base }).reasons).toContain("SAME_MEDICINE");
  });
});

describe("findSubstitutes", () => {
  it("ranks cheapest first and computes savings in paise + %", () => {
    const result = findSubstitutes(base, [
      med({ id: "c1", name: "MidPara", mrp: 2400n }),
      med({ id: "c2", name: "CheapPara", mrp: 1500n }),
      med({ id: "c3", name: "PriceyPara", mrp: 3600n }),
    ]);
    expect(result.substitutes.map((s) => s.medicine.name)).toEqual([
      "CheapPara",
      "MidPara",
      "PriceyPara",
    ]);
    expect(result.substitutes[0].savingsPaise).toBe(1500);
    expect(result.substitutes[0].savingsPercent).toBe(50);
    expect(result.substitutes[0].priceComparison).toBe("COMPARABLE");
    expect(result.substitutes[2].savingsPaise).toBe(-600);
    expect(result.disclaimerEn).toMatch(/not medical advice/i);
    expect(result.disclaimerHi.length).toBeGreaterThan(20);
  });

  it("never shows savings across different pack sizes", () => {
    const result = findSubstitutes(base, [
      med({ id: "c1", packSize: "30 tablets", mrp: 6000n }),
      med({ id: "c2", packSize: null, mrp: 1000n }),
    ]);
    for (const option of result.substitutes) {
      expect(option.priceComparison).toBe("DIFFERENT_PACK_SIZE");
      expect(option.savingsPaise).toBeNull();
      expect(option.savingsPercent).toBeNull();
    }
  });

  it("unknown price ranks last with PRICE_UNKNOWN", () => {
    const result = findSubstitutes(base, [
      med({ id: "c1", name: "NoPrice", mrp: null }),
      med({ id: "c2", name: "Priced", mrp: 2000n }),
    ]);
    expect(result.substitutes[0].medicine.name).toBe("Priced");
    expect(result.substitutes[1].priceComparison).toBe("PRICE_UNKNOWN");
  });

  it("different strength/form go to relatedNotEquivalent, clearly labelled", () => {
    const result = findSubstitutes(base, [
      med({ id: "c1", name: "StrongPara", strength: "650mg" }),
      med({ id: "c2", name: "SyrupPara", form: "syrup" }),
      med({ id: "c3", name: "OtherDrug", composition: "Ibuprofen" }),
    ]);
    expect(result.substitutes).toHaveLength(0);
    expect(result.relatedNotEquivalent.map((r) => r.medicine.name).sort()).toEqual([
      "StrongPara",
      "SyrupPara",
    ]);
    for (const related of result.relatedNotEquivalent) {
      expect(related.equivalent).toBe(false);
      expect(related.labelEn).toMatch(/NOT an equivalent/);
    }
  });

  it("Schedule X source offers nothing; X candidates are excluded", () => {
    const xSource = med({ id: "x1", schedule: "X", prescriptionRequired: true });
    const blocked = findSubstitutes(xSource, [med({ id: "c1" })]);
    expect(blocked.scheduleXBlocked).toBe(true);
    expect(blocked.substitutes).toHaveLength(0);
    expect(blocked.relatedNotEquivalent).toHaveLength(0);

    const result = findSubstitutes(base, [
      med({ id: "c1", schedule: "Schedule X", prescriptionRequired: true }),
    ]);
    expect(result.substitutes).toHaveLength(0);
    expect(result.relatedNotEquivalent).toHaveLength(0);
  });

  it("incomplete source data is flagged and yields no equivalence claims", () => {
    const incomplete = med({ id: "s1", composition: null, strength: null, form: null });
    const result = findSubstitutes(incomplete, [med({ id: "c1" })]);
    expect(result.insufficientCatalogueData).toBe(true);
    expect(result.substitutes).toHaveLength(0);
  });

  it("respects limit", () => {
    const candidates = Array.from({ length: 30 }, (_, i) =>
      med({ id: `c${i}`, name: `Para${i}`, mrp: BigInt(1000 + i) }),
    );
    expect(findSubstitutes(base, candidates, { limit: 5 }).substitutes).toHaveLength(5);
  });
});

describe("public projection + slug", () => {
  it("exposes catalogue fields only (no description/HSN/stock)", () => {
    const pub = toPublicMedicine({
      ...base,
      // Extra fields a DB row may carry must not leak through.
      ...({ description: "cures everything", hsnCode: "3004", quantity: 99 } as object),
    });
    expect(Object.keys(pub)).not.toContain("description");
    expect(Object.keys(pub)).not.toContain("hsnCode");
    expect(Object.keys(pub)).not.toContain("quantity");
    expect(pub.mrpPaise).toBe(3000);
    expect(pub.scheduleClass).toBe("OTC");
  });

  it("slug round-trips the medicine id", () => {
    const slug = medicineSlug(base);
    expect(slug).toContain("brandpara");
    expect(medicineIdFromSlug(slug)).toBe(base.id);
    expect(medicineIdFromSlug("no-id-here")).toBeNull();
  });
});
