import { describe, expect, it } from "vitest";
import {
  assignVariant,
  assertExperimentAllowed,
  blockedTermFor,
  bucketFor,
  flagEnabled,
  recordExposure,
  type ExperimentDefinition,
} from "@/lib/experiments";

const def: ExperimentDefinition = {
  key: "home_banner_copy",
  status: "RUNNING",
  rolloutPercent: 50,
  surface: "home_banner",
  variants: [
    { key: "control", weight: 1 },
    { key: "treatment", weight: 1 },
  ],
};

describe("bucketFor / assignment stability", () => {
  it("is deterministic for same key+subject", () => {
    expect(bucketFor("exp_a", "user-1")).toBe(bucketFor("exp_a", "user-1"));
    const a = assignVariant(def, "user-42");
    for (let i = 0; i < 20; i++) expect(assignVariant(def, "user-42")).toEqual(a);
  });
  it("differs across subjects and experiments", () => {
    const buckets = new Set(Array.from({ length: 100 }, (_, i) => bucketFor("exp_a", `u${i}`)));
    expect(buckets.size).toBeGreaterThan(90);
    expect(bucketFor("exp_a", "u1")).not.toBe(bucketFor("exp_b", "u1"));
  });
  it("rollout is monotonic: raising % never un-enrolls", () => {
    for (let i = 0; i < 200; i++) {
      const at10 = assignVariant({ ...def, rolloutPercent: 10 }, `u${i}`);
      const at90 = assignVariant({ ...def, rolloutPercent: 90 }, `u${i}`);
      if (at10.enrolled) expect(at90.enrolled).toBe(true);
    }
  });
  it("roughly respects rollout percent and variant weights", () => {
    let enrolled = 0;
    let treatment = 0;
    for (let i = 0; i < 4000; i++) {
      const a = assignVariant(def, `user-${i}`);
      if (a.enrolled) {
        enrolled++;
        if (a.variant === "treatment") treatment++;
      }
    }
    expect(enrolled / 4000).toBeGreaterThan(0.44);
    expect(enrolled / 4000).toBeLessThan(0.56);
    expect(treatment / enrolled).toBeGreaterThan(0.42);
    expect(treatment / enrolled).toBeLessThan(0.58);
  });
  it("100% rollout enrolls everyone; 0% no one", () => {
    expect(assignVariant({ ...def, rolloutPercent: 100 }, "anyone").enrolled).toBe(true);
    const none = assignVariant({ ...def, rolloutPercent: 0 }, "anyone");
    expect(none).toMatchObject({ enrolled: false, variant: "control", reason: "not_in_rollout" });
  });
});

describe("fail-safe states", () => {
  it("draft/paused/killed/global kill/missing subject all give control", () => {
    expect(assignVariant({ ...def, status: "DRAFT" }, "u1").reason).toBe("not_running");
    expect(assignVariant({ ...def, status: "PAUSED" }, "u1").variant).toBe("control");
    expect(assignVariant({ ...def, killed: true }, "u1").reason).toBe("killed");
    expect(
      assignVariant(def, "u1", { env: { EXPERIMENTS_KILL_SWITCH: "1" } as Record<string, string> }).reason,
    ).toBe("global_kill_switch");
    expect(assignVariant(def, null).reason).toBe("missing_subject");
    expect(assignVariant({ ...def, rolloutPercent: 500 }, "u1").reason).toBe("invalid_definition");
  });
  it("flagEnabled wraps single-variant flags", () => {
    const flag = { key: "new_search_ui", status: "RUNNING" as const, rolloutPercent: 100, surface: "search_ui" };
    expect(flagEnabled(flag, "u1")).toBe(true);
    expect(flagEnabled({ ...flag, rolloutPercent: 0 }, "u1")).toBe(false);
  });
});

describe("guardrail blocklist", () => {
  it.each<[string, string, string[] | undefined]>([
    ["schedule_h_gate_copy", "checkout", undefined],
    ["banner", "schedule_drug_pricing", undefined],
    ["banner", "home", ["rx-verify"]],
    ["otp_screen_redesign", "auth", undefined],
    ["consent_flow_v2", "onboarding", undefined],
    ["price_display", "medicine_card", undefined],
    ["payment_retry_copy", "checkout", undefined],
    ["licence_banner", "pharmacy", undefined],
    ["dosage_reminder", "home", undefined],
  ])("blocks %s / %s", (key, surface, tags) => {
    expect(blockedTermFor({ key, surface, tags })).not.toBeNull();
    expect(() => assertExperimentAllowed({ key, surface, tags })).toThrow(/blocklisted/);
    // Even if a blocklisted def somehow exists, assignment fails safe.
    const a = assignVariant({ ...def, key, surface, tags, rolloutPercent: 100 }, "u1");
    expect(a).toMatchObject({ enrolled: false, variant: "control", reason: "blocklisted_surface" });
  });
  it("allows benign surfaces", () => {
    expect(blockedTermFor({ key: "home_banner_copy", surface: "home_banner" })).toBeNull();
    expect(() => assertExperimentAllowed({ key: "search_sort_order", surface: "search_results" })).not.toThrow();
  });
});

describe("recordExposure", () => {
  it("emits only key/variant/enrolled and never throws", async () => {
    const seen: unknown[] = [];
    const ok = await recordExposure(assignVariant(def, "u1"), "u1", async (e) => seen.push(e));
    expect(ok).toBe(true);
    expect(JSON.stringify(seen)).not.toMatch(/phone|name|medicine/i);
    const bad = await recordExposure(assignVariant(def, "u1"), null, async () => {
      throw new Error("db down");
    });
    expect(bad).toBe(false);
  });
});
