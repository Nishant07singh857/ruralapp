import { describe, expect, it } from "vitest";
import {
  extractInventoryId,
  extractPharmacyIds,
  pharmacyDashboardCacheKeys,
} from "@/lib/pharmacy-cache";
import { cappedCacheTtlSeconds, PHARMACY_DASHBOARD_MAX_TTL_SECONDS } from "@/lib/redis";
import { isOptimizableImageUrl } from "@/lib/image-hosts";

// Audit item 47: stock mutations must invalidate the pharmacy public
// dashboard cache; item 44: external medicine photos must not crash
// next/image.

describe("pharmacy dashboard cache keys + TTL cap", () => {
  it("covers every key version ever written", () => {
    expect(pharmacyDashboardCacheKeys("p1")).toEqual([
      "pharmacy_dashboard_v3_p1",
      "pharmacy_dashboard_v2_p1",
      "pharmacy_dashboard_p1",
    ]);
  });

  it("caps the 1h caller TTL at the dashboard maximum", () => {
    expect(cappedCacheTtlSeconds("pharmacy_dashboard_v3_p1", 3600)).toBe(
      PHARMACY_DASHBOARD_MAX_TTL_SECONDS,
    );
    expect(PHARMACY_DASHBOARD_MAX_TTL_SECONDS).toBeLessThanOrEqual(300);
  });

  it("leaves other cache keys untouched", () => {
    expect(cappedCacheTtlSeconds("some_other_key", 3600)).toBe(3600);
    expect(cappedCacheTtlSeconds("pharmacy_dashboard_v3_p1", 60)).toBe(60);
  });
});

describe("extractPharmacyIds (Prisma mutation shapes in this codebase)", () => {
  it("inventory create: data.pharmacyId", () => {
    expect(
      extractPharmacyIds({ data: { pharmacyId: "p1", medicineId: "m1", quantity: 5 } }, null),
    ).toEqual(["p1"]);
  });

  it("inventory update with include: result.pharmacyId", () => {
    expect(
      extractPharmacyIds(
        { where: { id: "inv1" }, data: { quantity: 3 }, include: { medicine: true } },
        { id: "inv1", pharmacyId: "p2", quantity: 3 },
      ),
    ).toEqual(["p2"]);
  });

  it("stock decrement updateMany: no pharmacyId anywhere (lookup path)", () => {
    const args = { where: { id: "inv1", quantity: { gte: 2 } }, data: { quantity: { decrement: 2 } } };
    expect(extractPharmacyIds(args, { count: 1 })).toEqual([]);
    expect(extractInventoryId(args)).toBe("inv1");
  });

  it("createMany: dedupes pharmacy ids across rows", () => {
    expect(
      extractPharmacyIds(
        { data: [{ pharmacyId: "p1" }, { pharmacyId: "p1" }, { pharmacyId: "p3" }] },
        { count: 3 },
      ).sort(),
    ).toEqual(["p1", "p3"]);
  });

  it("upsert: create.pharmacyId", () => {
    expect(
      extractPharmacyIds(
        { where: { id: "inv1" }, create: { pharmacyId: "p4" }, update: { quantity: 1 } },
        null,
      ),
    ).toEqual(["p4"]);
  });
});

describe("isOptimizableImageUrl (next/image remotePatterns guard)", () => {
  it("same-origin and allowlisted storage hosts are optimizable", () => {
    expect(isOptimizableImageUrl("/images/med.png")).toBe(true);
    expect(isOptimizableImageUrl("https://abc.supabase.co/storage/v1/object/public/x.jpg")).toBe(true);
    expect(isOptimizableImageUrl("https://storage.googleapis.com/bucket/x.jpg")).toBe(true);
    expect(isOptimizableImageUrl("https://firebasestorage.googleapis.com/v0/b/x.jpg")).toBe(true);
    expect(isOptimizableImageUrl("https://lh3.googleusercontent.com/x.jpg")).toBe(true);
  });

  it("arbitrary external hosts render unoptimized instead of crashing", () => {
    expect(isOptimizableImageUrl("https://example.com/med.jpg")).toBe(false);
    expect(isOptimizableImageUrl("https://supabase.co.evil.com/x.jpg")).toBe(false);
    expect(isOptimizableImageUrl("http://abc.supabase.co/x.jpg")).toBe(false);
    expect(isOptimizableImageUrl("not a url")).toBe(false);
  });
});
