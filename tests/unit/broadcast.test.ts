import { describe, expect, it } from "vitest";
import {
  anonymizeRequestForPharmacy,
  extractPrescriptionStoragePath,
  haversineKm,
  normalizeRadiusKm,
  pharmacyFeedEligibility,
  rankResponses,
  redactContactInfo,
  responseDueAt,
  selectBroadcastTargets,
  INDIA_RADIUS_KM,
  RANKING_WEIGHTS,
  type BroadcastPharmacy,
} from "@/lib/broadcast";

// Radius broadcast: nearest verified pharmacies, anonymized, ranked.

const PATNA = { latitude: 25.5941, longitude: 85.1376 };
const GAYA = { latitude: 24.7955, longitude: 85.0002 }; // ~91 km from Patna

function pharmacy(partial: Partial<BroadcastPharmacy> & { id: string }): BroadcastPharmacy {
  return { verificationStatus: "APPROVED", rating: 4, ...partial };
}

describe("haversineKm", () => {
  it("is 0 for the same point and ~91km Patna->Gaya", () => {
    expect(haversineKm(PATNA, PATNA)).toBeCloseTo(0, 5);
    expect(haversineKm(PATNA, GAYA)).toBeGreaterThan(85);
    expect(haversineKm(PATNA, GAYA)).toBeLessThan(98);
  });
  it("returns Infinity for missing/invalid geo", () => {
    expect(haversineKm(PATNA, { latitude: null, longitude: null })).toBe(Number.POSITIVE_INFINITY);
    expect(haversineKm({ latitude: 0, longitude: 0 }, PATNA)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("selectBroadcastTargets", () => {
  it("picks nearest verified pharmacies within radius, nearest first, max 50", () => {
    const pharmacies = Array.from({ length: 60 }, (_, i) =>
      pharmacy({ id: `p${i}`, latitude: PATNA.latitude + i * 0.005, longitude: PATNA.longitude }),
    );
    pharmacies.push(pharmacy({ id: "unverified", latitude: PATNA.latitude, longitude: PATNA.longitude, verificationStatus: "PENDING" }));
    const { targets, mode } = selectBroadcastTargets(pharmacies, { ...PATNA, radiusKm: 50 });
    expect(mode).toBe("GEO");
    expect(targets).toHaveLength(50);
    expect(targets[0].pharmacyId).toBe("p0");
    expect(targets.map((t) => t.pharmacyId)).not.toContain("unverified");
    const distances = targets.map((t) => t.distanceKm!);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
  });

  it("radius is the cap: min 50km, never beyond the patient's pick", () => {
    const pharmacies = [
      pharmacy({ id: "near", latitude: PATNA.latitude + 0.01, longitude: PATNA.longitude }),
      // ~22km away: inside the 50km minimum even if a legacy 10 was stored
      pharmacy({ id: "mid", latitude: PATNA.latitude + 0.2, longitude: PATNA.longitude }),
      // Gaya ~91km: outside 50, inside 100
      pharmacy({ id: "far", ...GAYA }),
    ];
    const at50 = selectBroadcastTargets(pharmacies, { ...PATNA, radiusKm: 10 });
    expect(at50.targets.map((t) => t.pharmacyId)).toEqual(["near", "mid"]);
    const at100 = selectBroadcastTargets(pharmacies, { ...PATNA, radiusKm: 100 });
    expect(at100.targets.map((t) => t.pharmacyId)).toEqual(["near", "mid", "far"]);
  });

  it("Poora India targets every APPROVED pharmacy, geo or not, max 100", () => {
    const pharmacies = [
      pharmacy({ id: "near", ...PATNA }),
      pharmacy({ id: "far", ...GAYA }),
      pharmacy({ id: "no-geo", city: "Delhi", latitude: null, longitude: null }),
      pharmacy({ id: "unverified", ...PATNA, verificationStatus: "PENDING" }),
    ];
    const geo = selectBroadcastTargets(pharmacies, { ...PATNA, radiusKm: INDIA_RADIUS_KM });
    expect(geo.mode).toBe("INDIA");
    expect(geo.targets.map((t) => t.pharmacyId)).toEqual(["near", "far", "no-geo"]);
    expect(geo.targets.every((t) => t.matchType === "INDIA")).toBe(true);

    const noGeo = selectBroadcastTargets(pharmacies, { radiusKm: INDIA_RADIUS_KM });
    expect(noGeo.mode).toBe("INDIA");
    expect(noGeo.targets.map((t) => t.pharmacyId).sort()).toEqual(["far", "near", "no-geo"]);

    const many = Array.from({ length: 150 }, (_, i) =>
      pharmacy({ id: `m${i}`, latitude: PATNA.latitude + i * 0.01, longitude: PATNA.longitude }));
    expect(selectBroadcastTargets(many, { ...PATNA, radiusKm: INDIA_RADIUS_KM }).targets).toHaveLength(100);
  });

  it("normalizeRadiusKm clamps to 50..10000 with default 50", () => {
    expect(normalizeRadiusKm(undefined)).toBe(50);
    expect(normalizeRadiusKm(null)).toBe(50);
    expect(normalizeRadiusKm(10)).toBe(50);
    expect(normalizeRadiusKm(200)).toBe(200);
    expect(normalizeRadiusKm(99999)).toBe(INDIA_RADIUS_KM);
    expect(normalizeRadiusKm(NaN)).toBe(50);
  });

  it("adds same-city pharmacies without geo when still short", () => {
    const pharmacies = [
      pharmacy({ id: "near", ...PATNA }),
      pharmacy({ id: "city-no-geo", city: "Patna", latitude: null, longitude: null }),
      pharmacy({ id: "other-city", city: "Gaya", latitude: null, longitude: null }),
    ];
    const { targets } = selectBroadcastTargets(pharmacies, { ...PATNA, city: "patna", radiusKm: 50 });
    expect(targets.map((t) => t.pharmacyId)).toEqual(["near", "city-no-geo"]);
    expect(targets[1]).toMatchObject({ matchType: "CITY", distanceKm: null });
  });

  it("falls back to city match, then pincode prefix, then none without geo", () => {
    const pharmacies = [
      pharmacy({ id: "a", city: "Patna", pincode: "800001", rating: 3 }),
      pharmacy({ id: "b", city: "patna", pincode: "800002", rating: 5 }),
      pharmacy({ id: "c", city: "Gaya", pincode: "823001", rating: 5 }),
    ];
    const city = selectBroadcastTargets(pharmacies, { city: "PATNA" });
    expect(city.mode).toBe("CITY");
    expect(city.targets.map((t) => t.pharmacyId)).toEqual(["b", "a"]); // rating order

    const pin = selectBroadcastTargets(pharmacies, { pincode: "800099" });
    expect(pin.mode).toBe("PINCODE");
    expect(pin.targets.map((t) => t.pharmacyId).sort()).toEqual(["a", "b"]);

    const none = selectBroadcastTargets(pharmacies, { city: "Nowhere", pincode: "999999" });
    expect(none).toEqual({ targets: [], mode: "NONE" });
  });

  it("response SLA is 30 minutes", () => {
    const from = new Date("2026-12-12T10:00:00Z");
    expect(responseDueAt(from).toISOString()).toBe("2026-12-12T10:30:00.000Z");
  });
});

describe("rankResponses", () => {
  const created = new Date("2026-12-12T10:00:00Z");
  const at = (min: number) => new Date(created.getTime() + min * 60000);

  it("weights sum to 1", () => {
    const sum = Object.values(RANKING_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it("cheapest+nearest+fastest+best-rated ranks first with score 100", () => {
    const ranked = rankResponses(
      [
        { id: "worst", status: "AVAILABLE", price: 20000, distanceKm: 9, rating: 3, createdAt: at(30) },
        { id: "best", status: "AVAILABLE", price: 10000, distanceKm: 1, rating: 5, createdAt: at(0) },
      ],
      { requestCreatedAt: created },
    );
    expect(ranked[0].response.id).toBe("best");
    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].rankScore).toBe(100);
    expect(ranked[1].rank).toBe(2);
    expect(ranked[1].rankScore!).toBeLessThan(ranked[0].rankScore!);
  });

  it("price outweighs distance (0.40 vs 0.25) when other factors tie", () => {
    const ranked = rankResponses(
      [
        { id: "cheap-far", status: "AVAILABLE", price: 10000, distanceKm: 10, rating: 4, createdAt: at(5) },
        { id: "pricey-near", status: "AVAILABLE", price: 20000, distanceKm: 1, rating: 4, createdAt: at(5) },
      ],
      { requestCreatedAt: created },
    );
    expect(ranked[0].response.id).toBe("cheap-far");
  });

  it("NOT_AVAILABLE is unranked and last; missing price scores 0 on price", () => {
    const ranked = rankResponses(
      [
        { id: "na", status: "NOT_AVAILABLE", price: 1, distanceKm: 0.1, rating: 5, createdAt: at(0) },
        { id: "no-price", status: "CAN_SOURCE", price: null, distanceKm: null, rating: null, createdAt: at(10) },
      ],
      { requestCreatedAt: created },
    );
    expect(ranked[0].response.id).toBe("no-price");
    expect(ranked[0].breakdown!.price).toBe(0);
    expect(ranked[0].breakdown!.distance).toBe(0.5); // neutral
    expect(ranked[1]).toMatchObject({ rank: null, rankScore: null });
  });
});

describe("anonymizeRequestForPharmacy", () => {
  const request = {
    id: "r1", medicineName: "Metformin", medicineId: "m1", quantity: 2,
    status: "OPEN", radiusKm: 10, city: "Patna", pincode: "800001",
    notes: "Call me on 9876543210 or a@b.com", prescriptionId: "rx1",
    latitude: PATNA.latitude, longitude: PATNA.longitude,
    createdAt: new Date(), expiresAt: null, responseDueAt: null,
    patient: {
      address: "House 1, Secret Lane", city: "Patna", pincode: "800001",
      user: { name: "Secret Patient", phone: "9876543210", email: "a@b.com" },
    },
  };

  it("strips identity and exact geo pre-selection, redacts notes", () => {
    const anon = anonymizeRequestForPharmacy(request, { distanceKm: 2.5 });
    const json = JSON.stringify(anon);
    expect(json).not.toContain("Secret Patient");
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("Secret Lane");
    expect(json).not.toContain("a@b.com");
    expect(anon).toMatchObject({ anonymized: true, distanceKm: 2.5, hasPrescription: true, city: "Patna" });
    expect(anon.patient).toBeUndefined();
  });

  it("reveals contact only when selected", () => {
    const revealed = anonymizeRequestForPharmacy(request, { revealPatient: true });
    expect(revealed.anonymized).toBe(false);
    expect(revealed.patient).toMatchObject({ name: "Secret Patient", phone: "9876543210" });
  });

  it("redactContactInfo handles +91 numbers", () => {
    expect(redactContactInfo("ring +91 98765 43210 please")).not.toContain("98765");
    expect(redactContactInfo(null)).toBeNull();
  });
});

describe("pharmacyFeedEligibility (parchi feed)", () => {
  const open = { status: "OPEN", radiusKm: 50, ...PATNA, pincode: "800001" };
  const nearPharmacy = pharmacy({ id: "near", latitude: PATNA.latitude + 0.1, longitude: PATNA.longitude, pincode: "800002" });
  const farPharmacy = pharmacy({ id: "far", ...GAYA, pincode: "823001" });

  it("admits pharmacies inside the radius with distance, rejects outside", () => {
    const near = pharmacyFeedEligibility(open, nearPharmacy);
    expect(near.eligible).toBe(true);
    expect(near.via).toBe("GEO");
    expect(near.distanceKm!).toBeGreaterThan(5);
    expect(pharmacyFeedEligibility(open, farPharmacy).eligible).toBe(false);
    // Widening the radius to 100 admits Gaya (~91km).
    expect(pharmacyFeedEligibility({ ...open, radiusKm: 100 }, farPharmacy).eligible).toBe(true);
    // Legacy stored radius 10 still means the 50km minimum.
    expect(pharmacyFeedEligibility({ ...open, radiusKm: 10 }, nearPharmacy).eligible).toBe(true);
  });

  it("India radius admits every APPROVED pharmacy, even without geo", () => {
    const india = { ...open, radiusKm: INDIA_RADIUS_KM };
    expect(pharmacyFeedEligibility(india, farPharmacy)).toMatchObject({ eligible: true, via: "INDIA" });
    const noGeo = pharmacy({ id: "ng", latitude: null, longitude: null, pincode: "110001" });
    expect(pharmacyFeedEligibility(india, noGeo)).toMatchObject({ eligible: true, via: "INDIA", distanceKm: null });
    const pending = pharmacy({ id: "pd", ...PATNA, verificationStatus: "PENDING" });
    expect(pharmacyFeedEligibility(india, pending).eligible).toBe(false);
  });

  it("without geo, pincode prefix decides", () => {
    const noGeoRequest = { status: "OPEN", radiusKm: 50, latitude: null, longitude: null, pincode: "800001" };
    const sameArea = pharmacy({ id: "a", latitude: null, longitude: null, pincode: "800099" });
    const otherArea = pharmacy({ id: "b", latitude: null, longitude: null, pincode: "823001" });
    expect(pharmacyFeedEligibility(noGeoRequest, sameArea)).toMatchObject({ eligible: true, via: "PINCODE" });
    expect(pharmacyFeedEligibility(noGeoRequest, otherArea).eligible).toBe(false);
    expect(pharmacyFeedEligibility({ ...noGeoRequest, pincode: null }, sameArea).eligible).toBe(false);
  });

  it("closed/expired/consent-pending requests are never feed-visible", () => {
    for (const status of ["PENDING_CONSENT", "SELECTED", "EXPIRED", "CANCELLED", "CONVERTED"]) {
      expect(pharmacyFeedEligibility({ ...open, status }, nearPharmacy).eligible, status).toBe(false);
    }
    expect(pharmacyFeedEligibility({ ...open, status: "RESPONDED" }, nearPharmacy).eligible).toBe(true);
    const expired = { ...open, expiresAt: new Date(Date.now() - 1000) };
    expect(pharmacyFeedEligibility(expired, nearPharmacy).eligible).toBe(false);
  });
});

describe("extractPrescriptionStoragePath", () => {
  it("reads the durable serve URL, Supabase signed URL and S3 presigned URL", () => {
    expect(extractPrescriptionStoragePath(
      "/api/v1/uploads/prescription?bucket=prescriptions&path=user1%2F123-abc.jpg",
    )).toBe("user1/123-abc.jpg");
    expect(extractPrescriptionStoragePath(
      "https://x.supabase.co/storage/v1/object/sign/prescriptions/user1/123-abc.jpg?token=zzz",
    )).toBe("user1/123-abc.jpg");
    expect(extractPrescriptionStoragePath(
      "https://s3.example.com/swasth-medical-files/user1/123-abc.jpg?X-Amz-Signature=zzz",
    )).toBe("user1/123-abc.jpg");
  });
  it("rejects empty/traversal/unknown shapes", () => {
    expect(extractPrescriptionStoragePath(null)).toBeNull();
    expect(extractPrescriptionStoragePath("")).toBeNull();
    expect(extractPrescriptionStoragePath("/api/v1/uploads/prescription?path=../secret")).toBeNull();
    expect(extractPrescriptionStoragePath("https://example.com/about")).toBeNull();
  });
});
