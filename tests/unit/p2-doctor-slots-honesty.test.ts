import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildDoctorSlotDays,
  isPublishedSlotStart,
  validSchedules,
} from "@/lib/doctor-slots";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";

/**
 * P2 Batch B honesty pins:
 * - doctor slots come only from published DoctorClinicSchedule rows;
 *   no schedule = explicit NOT_PUBLISHED, never an invented grid;
 * - booking creation rejects unpublished times;
 * - Google "coming soon" is visible text, not a dead disabled button;
 * - ABHA verify is disabled (with reason) when the gateway is off.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

// 2026-12-23 is a Wednesday. 04:00 UTC = 09:30 IST.
const NOW = new Date("2026-12-23T04:00:00.000Z");
const WED = 3;

describe("doctor slot derivation (real availability only)", () => {
  it("no published schedule -> no days (never a fake 9-18 grid)", () => {
    expect(buildDoctorSlotDays([], [], NOW)).toEqual([]);
    expect(isPublishedSlotStart([], new Date("2026-12-24T04:30:00.000Z"))).toBe(false);
  });

  it("malformed schedule rows are dropped, not repaired into time", () => {
    expect(
      validSchedules([
        { dayOfWeek: 9, startTime: "10:00", endTime: "12:00", slotDurationMin: 30 },
        { dayOfWeek: WED, startTime: "12:00", endTime: "10:00", slotDurationMin: 30 },
        { dayOfWeek: WED, startTime: "ten", endTime: "12:00", slotDurationMin: 30 },
        { dayOfWeek: WED, startTime: "10:00", endTime: "12:00", slotDurationMin: 1 },
      ]),
    ).toEqual([]);
  });

  it("slots follow the published IST window and duration", () => {
    const days = buildDoctorSlotDays(
      [{ dayOfWeek: WED, startTime: "10:00", endTime: "11:30", slotDurationMin: 30 }],
      [],
      NOW,
    );
    expect(days).toHaveLength(1);
    expect(days[0].date).toBe("2026-12-23");
    expect(days[0].slots.map((s) => s.time)).toEqual(["10:00", "10:30", "11:00"]);
    // 10:00 IST = 04:30 UTC, regardless of server timezone.
    expect(days[0].slots[0].iso).toBe("2026-12-23T04:30:00.000Z");
    expect(days[0].slots.every((s) => s.available)).toBe(true);
  });

  it("past slots and overlapping bookings are unavailable", () => {
    const days = buildDoctorSlotDays(
      [{ dayOfWeek: WED, startTime: "09:00", endTime: "11:00", slotDurationMin: 30 }],
      [{ scheduledAt: new Date("2026-12-23T04:30:00.000Z"), durationMin: 30 }],
      NOW, // 09:30 IST
    );
    const byTime = Object.fromEntries(days[0].slots.map((s) => [s.time, s.available]));
    expect(byTime["09:00"]).toBe(false); // past
    expect(byTime["09:30"]).toBe(false); // not in the future
    expect(byTime["10:00"]).toBe(false); // booked 10:00-10:30 IST
    expect(byTime["10:30"]).toBe(true);
  });

  it("only aligned published starts are bookable", () => {
    const rows = [{ dayOfWeek: WED, startTime: "10:00", endTime: "12:00", slotDurationMin: 30 }];
    expect(isPublishedSlotStart(rows, new Date("2026-12-23T04:30:00.000Z"))).toBe(true); // 10:00 IST
    expect(isPublishedSlotStart(rows, new Date("2026-12-23T04:45:00.000Z"))).toBe(false); // 10:15 IST
    expect(isPublishedSlotStart(rows, new Date("2026-12-23T06:30:00.000Z"))).toBe(false); // 12:00 IST = end
    expect(isPublishedSlotStart(rows, new Date("2026-12-24T04:30:00.000Z"))).toBe(false); // Thursday
  });
});

describe("honesty wiring (source pins)", () => {
  it("slots route reads schedules and returns NOT_PUBLISHED, no mock grid", () => {
    const src = read("src/app/api/v1/doctors/[id]/slots/route.ts");
    expect(src).toContain("doctorClinics");
    expect(src).toContain("NOT_PUBLISHED");
    expect(src).not.toContain("baseSlots");
    expect(src).not.toContain("'09:00'");
  });

  it("booking creation enforces published slots", () => {
    const src = read("src/app/api/v1/appointments/route.ts");
    expect(src).toContain("isPublishedSlotStart");
    expect(src).toContain("DOCTOR_AVAILABILITY_NOT_PUBLISHED");
  });

  it("booking UI shows clinic-confirms copy and no dead step 2", () => {
    const src = read("src/components/app/patient/book-appointment.tsx");
    expect(src).toContain("appt.clinicConfirmsTiming");
    expect(src).toContain("slots.length > 0");
  });

  it("Google coming-soon is visible text, not a disabled button", () => {
    const src = read("src/components/app/auth/google-option.tsx");
    expect(src).toContain("googleSoonNote");
    expect(src).not.toContain("cursor-not-allowed");
    expect(src).not.toContain("title={labels.googleSoon}");
    const otp = read("src/components/app/auth/email-otp.tsx");
    expect(otp).toContain("step === 'email'");
  });

  it("ABHA verify disabled with visible reason when gateway off", () => {
    const src = read("src/components/app/patient/abha.tsx");
    expect(src).toContain("!status.gatewayConfigured");
    expect(src).toContain("abha-gateway-off");
  });

  it("new honesty copy exists in en + hi", () => {
    for (const key of ["appt.clinicConfirmsTiming", "appt.slotsFullNote", "auth2.googleSoonNote"]) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(hi[key], `hi ${key}`).toBeTruthy();
      expect(hi[key]).not.toBe(en[key]);
    }
  });
});
