import { describe, expect, it, vi } from "vitest";

// resolveStaffLab DB membership check: the session labId claim is only
// honoured when that lab still belongs to the user in the DB.

const labs = [
  { id: "lab-mine", userId: "u1", ownerDoctor: null },
  { id: "lab-doctor-owned", userId: null, ownerDoctor: { userId: "u1" } },
  { id: "lab-other", userId: "u2", ownerDoctor: null },
];

vi.mock("@/lib/db", () => ({
  db: {
    lab: {
      findFirst: async ({ where }: any) => {
        const member = (lab: any) =>
          where.OR.some(
            (cond: any) =>
              (cond.userId !== undefined && lab.userId === cond.userId) ||
              (cond.ownerDoctor !== undefined &&
                lab.ownerDoctor?.userId === cond.ownerDoctor.userId),
          );
        return (
          labs.find(
            (lab) =>
              (where.id === undefined || lab.id === where.id) && member(lab),
          ) ?? null
        );
      },
      findUnique: async ({ where }: any) =>
        labs.find((lab) => lab.id === where.id) ?? null,
    },
  },
}));

import { resolveStaffLab } from "@/lib/lab-server";

const session = (over: Record<string, unknown> = {}) =>
  ({ userId: "u1", role: "LAB_ADMIN", ...over }) as any;

describe("resolveStaffLab membership", () => {
  it("honours claimed labId when the user owns that lab", async () => {
    expect((await resolveStaffLab(session({ labId: "lab-mine" })))?.id).toBe(
      "lab-mine",
    );
    expect(
      (await resolveStaffLab(session({ labId: "lab-doctor-owned" })))?.id,
    ).toBe("lab-doctor-owned");
  });

  it("never resolves a claimed lab belonging to someone else", async () => {
    const lab = await resolveStaffLab(session({ labId: "lab-other" }));
    expect(lab?.id).not.toBe("lab-other");
    expect(lab?.id).toBe("lab-mine"); // falls back to own lab
  });

  it("non-lab-staff roles resolve to null", async () => {
    expect(
      await resolveStaffLab(session({ role: "PATIENT", labId: "lab-mine" })),
    ).toBeNull();
  });
});
