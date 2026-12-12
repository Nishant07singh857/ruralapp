import { describe, expect, it } from "vitest";
import {
  computeNextDueAt,
  deriveRefillsFromOrders,
  dosesPerDay,
  isChronicCandidate,
  isRefillReminderDue,
  parseDurationDays,
  resolveDaysSupply,
} from "@/lib/refill";

// Refill derivation: days supply from Rx duration/frequency, default 30d,
// reminder 3 days before due, once per cycle, chronic filter.

describe("parseDurationDays / dosesPerDay / resolveDaysSupply", () => {
  it("parses duration units", () => {
    expect(parseDurationDays("30 days")).toBe(30);
    expect(parseDurationDays("1 month")).toBe(30);
    expect(parseDurationDays("2 weeks")).toBe(14);
    expect(parseDurationDays("15 din")).toBe(15);
    expect(parseDurationDays("")).toBeNull();
    expect(parseDurationDays(null)).toBeNull();
  });

  it("parses frequency patterns", () => {
    expect(dosesPerDay("1-0-1")).toBe(2);
    expect(dosesPerDay("1-1-1")).toBe(3);
    expect(dosesPerDay("BD")).toBe(2);
    expect(dosesPerDay("OD")).toBe(1);
    expect(dosesPerDay("twice daily")).toBe(2);
    expect(dosesPerDay("as needed")).toBeNull();
  });

  it("duration wins, then quantity/frequency, then default 30", () => {
    expect(resolveDaysSupply({ duration: "2 weeks", frequency: "1-0-1", quantity: 60 })).toBe(14);
    expect(resolveDaysSupply({ frequency: "1-0-1", quantity: 60 })).toBe(30);
    expect(resolveDaysSupply({ frequency: "1-1-1", quantity: 15 })).toBe(5);
    expect(resolveDaysSupply({})).toBe(30);
    expect(resolveDaysSupply({ duration: "9999 days" })).toBe(365); // clamped
  });
});

describe("due-date math + reminder window", () => {
  const delivered = new Date("2026-11-12T10:00:00Z");

  it("nextDue = delivered + daysSupply", () => {
    expect(computeNextDueAt(delivered, 30).toISOString()).toBe("2026-12-12T10:00:00.000Z");
  });

  it("reminder due from 3 days before due date, once per cycle", () => {
    const schedule = { status: "ACTIVE", nextDueAt: new Date("2026-12-12T10:00:00Z") };
    expect(isRefillReminderDue(schedule, new Date("2026-12-08T10:00:00Z"))).toBe(false);
    expect(isRefillReminderDue(schedule, new Date("2026-12-09T10:00:00Z"))).toBe(true);
    expect(isRefillReminderDue(schedule, new Date("2026-12-20T10:00:00Z"))).toBe(true); // overdue still due
    // Already reminded this cycle:
    expect(
      isRefillReminderDue(
        { ...schedule, lastRemindedAt: new Date("2026-12-10T10:00:00Z") },
        new Date("2026-12-11T10:00:00Z"),
      ),
    ).toBe(false);
    // Reminded in a PREVIOUS cycle does not suppress this one:
    expect(
      isRefillReminderDue(
        { ...schedule, lastRemindedAt: new Date("2026-11-10T10:00:00Z") },
        new Date("2026-12-11T10:00:00Z"),
      ),
    ).toBe(true);
    // Snoozed / paused never due:
    expect(
      isRefillReminderDue(
        { ...schedule, snoozedUntil: new Date("2026-12-15T10:00:00Z") },
        new Date("2026-12-11T10:00:00Z"),
      ),
    ).toBe(false);
    expect(isRefillReminderDue({ ...schedule, status: "PAUSED" }, new Date("2026-12-11T10:00:00Z"))).toBe(false);
  });
});

describe("isChronicCandidate", () => {
  it("chronic category, long supply, or repeat orders qualify", () => {
    expect(isChronicCandidate({ category: "antidiabetic", daysSupply: 10, deliveredOrderCount: 1 })).toBe(true);
    expect(isChronicCandidate({ category: "analgesic", daysSupply: 30, deliveredOrderCount: 1 })).toBe(true);
    expect(isChronicCandidate({ category: "analgesic", daysSupply: 5, deliveredOrderCount: 2 })).toBe(true);
    expect(isChronicCandidate({ category: "antibiotic", daysSupply: 5, deliveredOrderCount: 1 })).toBe(false);
  });
});

describe("deriveRefillsFromOrders", () => {
  it("latest delivery per medicine, Rx duration applied, acute course filtered", () => {
    const derived = deriveRefillsFromOrders([
      {
        id: "o-old", pharmacyId: "ph1", prescriptionId: "rx1",
        updatedAt: new Date("2026-10-12T10:00:00Z"),
        items: [{ medicineId: "m1", medicineName: "Metformin 500", quantity: 60, medicine: { category: "antidiabetic" } }],
        prescriptionItems: [{ medicineName: "Metformin 500", duration: "30 days", frequency: "1-0-1", quantity: 60 }],
      },
      {
        id: "o-new", pharmacyId: "ph2", prescriptionId: "rx1",
        updatedAt: new Date("2026-11-12T10:00:00Z"),
        items: [
          { medicineId: "m1", medicineName: "Metformin 500", quantity: 60, medicine: { category: "antidiabetic" } },
          { medicineId: "m2", medicineName: "Amoxicillin 250", quantity: 15, medicine: { category: "antibiotic" } },
        ],
        prescriptionItems: [
          { medicineName: "Metformin 500", duration: "30 days", frequency: "1-0-1", quantity: 60 },
          { medicineName: "Amoxicillin 250", duration: "5 days", frequency: "1-1-1", quantity: 15 },
        ],
      },
    ]);
    expect(derived).toHaveLength(1); // antibiotic course excluded
    expect(derived[0]).toMatchObject({
      medicineName: "Metformin 500",
      sourceOrderId: "o-new",
      pharmacyId: "ph2",
      daysSupply: 30,
    });
    expect(derived[0].nextDueAt.toISOString()).toBe("2026-12-12T10:00:00.000Z");
  });

  it("defaults to 30d supply with no prescription data", () => {
    const derived = deriveRefillsFromOrders([
      {
        id: "o1", pharmacyId: "ph1", updatedAt: new Date("2026-11-12T10:00:00Z"),
        items: [{ medicineName: "Amlodipine 5", quantity: 30, medicine: { category: "antihypertensive" } }],
      },
    ]);
    expect(derived[0].daysSupply).toBe(30);
  });
});
