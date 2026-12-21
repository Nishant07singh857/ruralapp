import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Patient register route regression (verify finisher 2026-12-21):
 * the /register screen posts to /api/v1/auth/register, but the handler
 * only existed at POST /api/v1/auth — every patient signup 404'd.
 * The register route file must exist and reuse that handler.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("patient register route", () => {
  it("screen posts /auth/register and that route exists", () => {
    const screen = read("src/components/app/patient-register.tsx");
    expect(screen).toContain("'/auth/register'");
    expect(
      existsSync(join(process.cwd(), "src/app/api/v1/auth/register/route.ts")),
    ).toBe(true);
  });

  it("register route reuses the patient handler from ../route", () => {
    const route = read("src/app/api/v1/auth/register/route.ts");
    expect(route).toContain("from '../route'");
    expect(route).toContain("export const POST");
  });
});
