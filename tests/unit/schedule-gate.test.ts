import { describe, expect, it } from "vitest";
import { classifySchedule, evaluateGate, isGateBlocking } from "@/lib/schedule-gate";

// Schedule H/H1/X gate: X never sold online, H/H1 need a verified
// prescription + pharmacist approval, unknown Rx fails closed as H.

describe("classifySchedule", () => {
  it("classifies Schedule X in all stored spellings", () => {
    expect(classifySchedule("X")).toBe("X");
    expect(classifySchedule("Schedule X")).toBe("X");
    expect(classifySchedule("schedule-x")).toBe("X");
    expect(classifySchedule({ schedule: " X " })).toBe("X");
  });

  it("classifies Schedule H1 (distinct from H)", () => {
    expect(classifySchedule("H1")).toBe("H1");
    expect(classifySchedule("Schedule H1")).toBe("H1");
    expect(classifySchedule("h-1")).toBe("H1");
    expect(classifySchedule({ schedule: "H1", prescriptionRequired: true })).toBe("H1");
  });

  it("classifies Schedule H", () => {
    expect(classifySchedule("H")).toBe("H");
    expect(classifySchedule("Schedule H")).toBe("H");
    expect(classifySchedule({ schedule: "h" })).toBe("H");
  });

  it("classifies OTC / GSL / NONE as OTC", () => {
    expect(classifySchedule("OTC")).toBe("OTC");
    expect(classifySchedule("GSL")).toBe("OTC");
    expect(classifySchedule("NONE")).toBe("OTC");
    expect(classifySchedule({ schedule: "OTC", prescriptionRequired: false })).toBe("OTC");
  });

  it("fails closed: unknown/empty schedule + Rx-required is treated as H", () => {
    expect(classifySchedule({ schedule: null, prescriptionRequired: true })).toBe("H");
    expect(classifySchedule({ schedule: "", prescriptionRequired: true })).toBe("H");
    expect(classifySchedule({ schedule: "Schedule C", prescriptionRequired: true })).toBe("H");
    expect(classifySchedule({ prescriptionRequired: true })).toBe("H");
  });

  it("unknown/empty schedule without Rx flag is OTC", () => {
    expect(classifySchedule(null)).toBe("OTC");
    expect(classifySchedule(undefined)).toBe("OTC");
    expect(classifySchedule("")).toBe("OTC");
    expect(classifySchedule({ schedule: null, prescriptionRequired: false })).toBe("OTC");
    expect(classifySchedule({})).toBe("OTC");
  });
});

describe("evaluateGate", () => {
  it("OTC-only order needs no gate", () => {
    const d = evaluateGate(
      [{ medicine: { name: "Paracetamol", schedule: "OTC" } }],
      null,
    );
    expect(d.gateStatus).toBe("NOT_REQUIRED");
    expect(d.highestSchedule).toBe("OTC");
    expect(d.reason).toBeNull();
    expect(d.gatedItems).toEqual([]);
  });

  it("empty item list needs no gate", () => {
    const d = evaluateGate([], null);
    expect(d.gateStatus).toBe("NOT_REQUIRED");
    expect(d.highestSchedule).toBe("OTC");
  });

  it("Schedule X is REJECTED even with a verified prescription", () => {
    const d = evaluateGate(
      [
        { medicine: { name: "Paracetamol", schedule: "OTC" } },
        { medicine: { name: "Morphine", schedule: "Schedule X" } },
      ],
      { verificationStatus: "VERIFIED" },
    );
    expect(d.gateStatus).toBe("REJECTED");
    expect(d.highestSchedule).toBe("X");
    expect(d.gatedItems).toContain("Morphine");
    expect(d.reason).toMatch(/Schedule X/);
  });

  it("H items with a VERIFIED prescription are APPROVED", () => {
    const d = evaluateGate(
      [{ medicine: { name: "Amoxicillin", schedule: "H", prescriptionRequired: true } }],
      { verificationStatus: "VERIFIED" },
    );
    expect(d.gateStatus).toBe("APPROVED");
    expect(d.highestSchedule).toBe("H");
    expect(d.gatedItems).toEqual(["Amoxicillin"]);
  });

  it("H1 items with a VERIFIED prescription are APPROVED, highest is H1", () => {
    const d = evaluateGate(
      [
        { medicine: { name: "Amoxicillin", schedule: "H" } },
        { medicine: { name: "Tramadol", schedule: "H1" } },
      ],
      { verificationStatus: "VERIFIED" },
    );
    expect(d.gateStatus).toBe("APPROVED");
    expect(d.highestSchedule).toBe("H1");
    expect(d.gatedItems).toEqual(["Amoxicillin", "Tramadol"]);
  });

  it("H items without any prescription are PENDING", () => {
    const d = evaluateGate(
      [{ medicine: { name: "Amoxicillin", schedule: "H" } }],
      null,
    );
    expect(d.gateStatus).toBe("PENDING");
    expect(d.highestSchedule).toBe("H");
    expect(d.reason).toMatch(/verified prescription/);
  });

  it("H1 items with an unverified prescription are PENDING", () => {
    for (const verificationStatus of ["PENDING", "REJECTED", null, undefined]) {
      const d = evaluateGate(
        [{ medicine: { name: "Tramadol", schedule: "H1" } }],
        { verificationStatus },
      );
      expect(d.gateStatus).toBe("PENDING");
      expect(d.highestSchedule).toBe("H1");
    }
  });

  it("unknown-schedule Rx item fails closed to PENDING without verified Rx", () => {
    const d = evaluateGate(
      [{ medicineName: "MysteryMed", schedule: null, prescriptionRequired: true }],
      undefined,
    );
    expect(d.gateStatus).toBe("PENDING");
    expect(d.highestSchedule).toBe("H");
    expect(d.gatedItems).toEqual(["MysteryMed"]);
  });

  it("accepts flat items without a nested medicine object", () => {
    const d = evaluateGate([{ name: "Cetirizine", schedule: "OTC" }], null);
    expect(d.gateStatus).toBe("NOT_REQUIRED");
  });
});

describe("isGateBlocking", () => {
  it("blocks PENDING and REJECTED only", () => {
    expect(isGateBlocking("PENDING")).toBe(true);
    expect(isGateBlocking("REJECTED")).toBe(true);
    expect(isGateBlocking("APPROVED")).toBe(false);
    expect(isGateBlocking("NOT_REQUIRED")).toBe(false);
    expect(isGateBlocking(null)).toBe(false);
    expect(isGateBlocking(undefined)).toBe(false);
  });
});
