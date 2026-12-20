import { describe, expect, it } from "vitest";
import { classifySchedule, evaluateGate, evaluateGateApproval, isGateBlocking } from "@/lib/schedule-gate";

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

  it("fails closed: unknown/empty schedule is H even without Rx flag", () => {
    // OTC requires BOTH an explicit OTC/GSL/NONE label AND
    // prescriptionRequired === false; anything unproven is Schedule H.
    expect(classifySchedule(null)).toBe("H");
    expect(classifySchedule(undefined)).toBe("H");
    expect(classifySchedule("")).toBe("H");
    expect(classifySchedule({ schedule: null, prescriptionRequired: false })).toBe("H");
    expect(classifySchedule({})).toBe("H");
    expect(classifySchedule({ schedule: "OTC" })).toBe("H");
    expect(classifySchedule({ schedule: "OTC", prescriptionRequired: null })).toBe("H");
    expect(classifySchedule({ schedule: "OTC", prescriptionRequired: true })).toBe("H");
  });
});

describe("evaluateGate", () => {
  it("OTC-only order needs no gate", () => {
    const d = evaluateGate(
      [{ medicine: { name: "Paracetamol", schedule: "OTC", prescriptionRequired: false } }],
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

  it("H items with a bound VERIFIED prescription are APPROVED", () => {
    const d = evaluateGate(
      [{ medicine: { name: "Amoxicillin", schedule: "H", prescriptionRequired: true }, quantity: 10 }],
      {
        verificationStatus: "VERIFIED",
        patientId: "patient-1",
        issuedAt: new Date(),
        items: [{ medicineName: "Amoxicillin", quantity: 10 }],
      },
      { patientId: "patient-1" },
    );
    expect(d.gateStatus).toBe("APPROVED");
    expect(d.highestSchedule).toBe("H");
    expect(d.gatedItems).toEqual(["Amoxicillin"]);
  });

  it("H1 items with a bound VERIFIED prescription are APPROVED, highest is H1", () => {
    const d = evaluateGate(
      [
        { medicine: { name: "Amoxicillin", schedule: "H" }, quantity: 10 },
        { medicine: { name: "Tramadol", schedule: "H1" }, quantity: 5 },
      ],
      {
        verificationStatus: "VERIFIED",
        patientId: "patient-1",
        issuedAt: new Date(),
        items: [
          { medicineName: "Amoxicillin", quantity: 10 },
          { medicineName: "Tramadol", quantity: 5 },
        ],
      },
      { patientId: "patient-1" },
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
    const d = evaluateGate(
      [{ name: "Cetirizine", schedule: "OTC", prescriptionRequired: false }],
      null,
    );
    expect(d.gateStatus).toBe("NOT_REQUIRED");
  });

  it("unbound VERIFIED prescription stays PENDING (never auto-approves)", () => {
    const item = { medicine: { name: "Amoxicillin", schedule: "H" }, quantity: 10 };
    // No patient/items/expiry binding at all.
    expect(evaluateGate([item], { verificationStatus: "VERIFIED" }).gateStatus).toBe("PENDING");
    // Bound to a different patient.
    expect(
      evaluateGate(
        [item],
        {
          verificationStatus: "VERIFIED",
          patientId: "patient-2",
          issuedAt: new Date(),
          items: [{ medicineName: "Amoxicillin", quantity: 10 }],
        },
        { patientId: "patient-1" },
      ).gateStatus,
    ).toBe("PENDING");
    // Ordered quantity exceeds the prescribed quantity.
    expect(
      evaluateGate(
        [{ ...item, quantity: 20 }],
        {
          verificationStatus: "VERIFIED",
          patientId: "patient-1",
          issuedAt: new Date(),
          items: [{ medicineName: "Amoxicillin", quantity: 10 }],
        },
        { patientId: "patient-1" },
      ).gateStatus,
    ).toBe("PENDING");
  });
});

describe("isGateBlocking", () => {
  it("blocks everything except explicit APPROVED / NOT_REQUIRED (fail closed)", () => {
    expect(isGateBlocking("PENDING")).toBe(true);
    expect(isGateBlocking("REJECTED")).toBe(true);
    expect(isGateBlocking("APPROVED")).toBe(false);
    expect(isGateBlocking("NOT_REQUIRED")).toBe(false);
    expect(isGateBlocking(null)).toBe(true);
    expect(isGateBlocking(undefined)).toBe(true);
    expect(isGateBlocking("")).toBe(true);
  });
});

describe("evaluateGateApproval (pharmacist APPROVE, P0 regression)", () => {
  const hItem = [{ medicine: { name: "Amoxicillin", schedule: "H", prescriptionRequired: true } }];
  const h1Item = [{ medicine: { name: "Tramadol", schedule: "H1" } }];

  it("blocks Schedule H approval with NO prescription attached", () => {
    const d = evaluateGateApproval(hItem, null);
    expect(d.ok).toBe(false);
    expect(d.code).toBe("PRESCRIPTION_REQUIRED");
    expect(d.highestSchedule).toBe("H");
    expect(d.gatedItems).toEqual(["Amoxicillin"]);
  });

  it("blocks Schedule H1 approval with NO prescription attached", () => {
    const d = evaluateGateApproval(h1Item, undefined);
    expect(d.ok).toBe(false);
    expect(d.code).toBe("PRESCRIPTION_REQUIRED");
    expect(d.highestSchedule).toBe("H1");
  });

  it("blocks unknown-schedule Rx item approval without prescription (fail closed)", () => {
    const d = evaluateGateApproval(
      [{ medicineName: "MysteryMed", schedule: null, prescriptionRequired: true }],
      null,
    );
    expect(d.ok).toBe(false);
    expect(d.code).toBe("PRESCRIPTION_REQUIRED");
  });

  it("blocks approval against a REJECTED or EXPIRED prescription", () => {
    for (const rx of [
      { verificationStatus: "REJECTED", status: "REJECTED" },
      { verificationStatus: "PENDING", status: "EXPIRED" },
    ]) {
      const d = evaluateGateApproval(hItem, rx);
      expect(d.ok).toBe(false);
      expect(d.code).toBe("PRESCRIPTION_REJECTED");
    }
  });

  it("allows approval with an attached pending prescription (approval verifies it)", () => {
    const d = evaluateGateApproval(h1Item, { verificationStatus: "PENDING", status: "UPLOADED" });
    expect(d.ok).toBe(true);
    expect(d.code).toBe("OK");
  });

  it("allows approval with an already VERIFIED prescription", () => {
    const d = evaluateGateApproval(hItem, { verificationStatus: "VERIFIED", status: "VERIFIED" });
    expect(d.ok).toBe(true);
  });

  it("blocks Schedule X approval even with a verified prescription", () => {
    const d = evaluateGateApproval(
      [{ medicine: { name: "Morphine", schedule: "Schedule X" } }],
      { verificationStatus: "VERIFIED", status: "VERIFIED" },
    );
    expect(d.ok).toBe(false);
    expect(d.code).toBe("SCHEDULE_X_BLOCKED");
  });

  it("allows OTC-only approval without prescription", () => {
    const d = evaluateGateApproval(
      [{ medicine: { name: "Paracetamol", schedule: "OTC", prescriptionRequired: false } }],
      null,
    );
    expect(d.ok).toBe(true);
    expect(d.highestSchedule).toBe("OTC");
  });
});
