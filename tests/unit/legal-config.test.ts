import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { dict as en } from "@/lib/i18n/en";
import { dict as hi } from "@/lib/i18n/hi";
import {
  LEGAL_ENV_VARS,
  legalEntityDetails,
  legalNoticeStamp,
} from "@/lib/legal-entity";
import { grievanceOfficer } from "@/lib/data-rights";

// Audit D-18/C-H08/C-M09: one legal config source for every legal page,
// OWNER-TO-FILL until the owner publishes real details, env vars
// documented where an operator will actually look, and a DPDP notice
// version stamp on consent records (structure only — no invented
// version).

const root = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("legal single config source (batch C)", () => {
  it("every publishable field is OWNER-TO-FILL by default", () => {
    const empty = legalEntityDetails({});
    expect(empty.configured).toBe(false);
    expect(empty.missing.sort()).toEqual(Object.keys(LEGAL_ENV_VARS).sort());
    for (const field of Object.keys(LEGAL_ENV_VARS)) {
      expect(empty[field as keyof typeof LEGAL_ENV_VARS], field).toBeNull();
    }
  });

  it("env vars are documented in .env.example and render.yaml", () => {
    const example = read(".env.example");
    const render = read("render.yaml");
    for (const envVar of Object.values(LEGAL_ENV_VARS)) {
      expect(example, envVar).toContain(`${envVar}=`);
      expect(render, envVar).toContain(`key: ${envVar}`);
    }
    // Audit C-M09 stragglers documented too.
    for (const envVar of ["AI_PROVIDER_API_KEY", "AI_OPS_LLM_ENABLED", "DB_SIZE_LIMIT_BYTES"]) {
      expect(example, envVar).toContain(`${envVar}=`);
      expect(render, envVar).toContain(`key: ${envVar}`);
    }
  });

  it("legal dialog reads jurisdiction/version/contacts from the config", () => {
    const ui = read("src/components/app/common/legal.tsx");
    for (const needle of [
      "entity.jurisdiction",
      "entity.supportEmail",
      "entity.securityEmail",
      "entity.domain",
      "entity.noticeVersion",
      "entity.grievanceOfficerPhone",
    ]) {
      expect(ui, needle).toContain(needle);
    }
  });

  it("row labels exist en+hi", () => {
    for (const k of [
      "legal.entity.jurisdiction",
      "legal.entity.support",
      "legal.entity.security",
      "legal.entity.domain",
      "legal.entity.noticeVersion",
    ]) {
      expect(en[k], k).toBeTruthy();
      expect(hi[k], k).toBeTruthy();
    }
  });

  it("notice stamp is honestly pending until owner publishes a version", () => {
    expect(legalNoticeStamp({})).toEqual({
      noticeVersion: null,
      noticeEffectiveDate: null,
      noticePending: true,
    });
    expect(
      legalNoticeStamp({
        NEXT_PUBLIC_LEGAL_NOTICE_VERSION: "1.0",
        NEXT_PUBLIC_LEGAL_NOTICE_EFFECTIVE_DATE: "2027-01-15",
      }),
    ).toEqual({
      noticeVersion: "1.0",
      noticeEffectiveDate: "2027-01-15",
      noticePending: false,
    });
  });

  it("consent grant/revoke audit metadata carries the notice stamp", () => {
    for (const f of [
      "src/lib/consent.ts",
      "src/app/api/v1/consents/route.ts",
      "src/app/api/v1/prescriptions/[id]/share/route.ts",
      "src/app/api/v1/doctor/patient-link/route.ts",
    ]) {
      expect(read(f), f).toContain("...legalNoticeStamp()");
    }
  });

  it("server grievance officer falls back to the published config", () => {
    const officer = grievanceOfficer({
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_NAME: "Example Officer",
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_EMAIL: "officer@example.invalid",
      NEXT_PUBLIC_LEGAL_GRIEVANCE_OFFICER_PHONE: "+91-0000000000",
    } as unknown as NodeJS.ProcessEnv);
    expect(officer).toMatchObject({
      name: "Example Officer",
      email: "officer@example.invalid",
      phone: "+91-0000000000",
      configured: true,
    });
    expect(grievanceOfficer({} as NodeJS.ProcessEnv).configured).toBe(false);
  });
});
