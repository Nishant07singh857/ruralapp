import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// P0 regressions (18 Dec re-test):
// 1. A PENDING pharmacy could register and log in unverified — the public
//    pharmacy/register (and register-lab) user.create missed active:false
//    (schema default true; login only blocks !user.active).
// 2. A Schedule H/H1 order could be pharmacist-APPROVED with no
//    prescription attached — the gate route never checked.
//
// Route handlers need a DB, so these are source guards in the same style
// as the other audit tests; the pure approval logic itself is unit-tested
// in schedule-gate.test.ts (evaluateGateApproval).

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("pending partner cannot log in (active:false at registration)", () => {
  it("pharmacy/register creates the user inactive", () => {
    const src = read("src/app/api/v1/pharmacy/register/route.ts");
    expect(src).toContain("role: 'PHARMACY_ADMIN'");
    expect(src).toContain("active: false");
    expect(src).toContain("verificationStatus: 'PENDING'");
  });

  it("register-lab creates the user inactive", () => {
    const src = read("src/app/api/v1/auth/register-lab/route.ts");
    expect(src).toContain("active: false");
    expect(src).toContain("verificationStatus: 'PENDING'");
  });

  it("register-request (pharmacy/doctor/lab/delivery) creates the user inactive", () => {
    const src = read("src/app/api/v1/auth/register-request/route.ts");
    expect(src).toContain("active: false");
  });

  it("login blocks inactive accounts", () => {
    const src = read("src/app/api/v1/auth/login/route.ts");
    expect(src).toContain("if (!user.active)");
  });

  it("admin verify routes activate the login only on APPROVED", () => {
    for (const p of [
      "src/app/api/v1/admin/pharmacies/[id]/verify/route.ts",
      "src/app/api/v1/admin/labs/[id]/verify/route.ts",
      "src/app/api/v1/admin/doctors/[id]/verify/route.ts",
    ]) {
      const src = read(p);
      expect(src, p).toContain("data: { active: status === 'APPROVED' }");
    }
    const requests = read("src/app/api/v1/admin/registration-requests/route.ts");
    expect(requests).toContain("data: { active: approved }");
  });
});

describe("Schedule H/H1 gate approval requires a prescription (server-side)", () => {
  it("gate route evaluates approval before any write and blocks with the decision code", () => {
    const src = read("src/app/api/v1/orders/[id]/gate/route.ts");
    expect(src).toContain("evaluateGateApproval(order.items, prescription)");
    expect(src).toContain("if (!approval.ok) return badRequest(");
    // The guard must run before the gate-claim transaction.
    expect(src.indexOf("evaluateGateApproval")).toBeLessThan(src.indexOf("db.$transaction"));
  });
});
