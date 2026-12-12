import { describe, expect, it } from "vitest";
import {
  estimateEtaMinutes,
  pickPartner,
  rankPartners,
  type PartnerCandidate,
} from "@/lib/delivery-assignment";
import {
  canReassign,
  canTransition,
  deliveryStepIndex,
  isActiveDelivery,
  isTerminalDelivery,
  nextDeliveryStates,
} from "@/lib/delivery-state";

const NOW = new Date("2026-12-12T10:00:00Z");
const PHARMACY = { latitude: 25.5941, longitude: 85.1376 }; // Patna

function partner(partial: Partial<PartnerCandidate> & { partnerId: string }): PartnerCandidate {
  return {
    active: true,
    available: true,
    latitude: PHARMACY.latitude + 0.01, // ~1.1 km away
    longitude: PHARMACY.longitude,
    locationUpdatedAt: new Date(NOW.getTime() - 2 * 60_000),
    activeDeliveries: 0,
    rating: 4.2,
    ...partial,
  };
}

describe("rankPartners", () => {
  it("picks the nearest available partner", () => {
    const near = partner({ partnerId: "near", latitude: PHARMACY.latitude + 0.005 });
    const far = partner({ partnerId: "far", latitude: PHARMACY.latitude + 0.05 });
    const { ranked } = rankPartners([far, near], PHARMACY, { now: NOW });
    expect(ranked.map((r) => r.partnerId)).toEqual(["near", "far"]);
    expect(pickPartner([far, near], PHARMACY, { now: NOW })?.partnerId).toBe("near");
  });

  it("excludes unavailable, inactive, stale-location and capped partners with reasons", () => {
    const candidates = [
      partner({ partnerId: "off", available: false }),
      partner({ partnerId: "inactive", active: false }),
      partner({ partnerId: "stale", locationUpdatedAt: new Date(NOW.getTime() - 16 * 60_000) }),
      partner({ partnerId: "noloc", latitude: null, longitude: null }),
      partner({ partnerId: "capped", activeDeliveries: 3 }),
      partner({ partnerId: "owncap", activeDeliveries: 1, maxActiveDeliveries: 1 }),
      partner({ partnerId: "ok" }),
    ];
    const { ranked, excluded } = rankPartners(candidates, PHARMACY, { now: NOW });
    expect(ranked.map((r) => r.partnerId)).toEqual(["ok"]);
    const reasons = Object.fromEntries(excluded.map((e) => [e.partnerId, e.reason]));
    expect(reasons).toEqual({
      off: "UNAVAILABLE",
      inactive: "INACTIVE",
      stale: "STALE_LOCATION",
      noloc: "STALE_LOCATION",
      capped: "LOAD_CAP",
      owncap: "LOAD_CAP",
    });
  });

  it("load balancing: a slightly farther idle partner beats a loaded near one", () => {
    const nearLoaded = partner({
      partnerId: "near-loaded",
      latitude: PHARMACY.latitude + 0.005, // ~0.55 km
      activeDeliveries: 2, // +3.0 effective km
    });
    const farIdle = partner({
      partnerId: "far-idle",
      latitude: PHARMACY.latitude + 0.02, // ~2.2 km
      activeDeliveries: 0,
    });
    const { ranked } = rankPartners([nearLoaded, farIdle], PHARMACY, { now: NOW });
    expect(ranked[0].partnerId).toBe("far-idle");
  });

  it("rating tiebreak: equal distance/load, higher rating wins", () => {
    const a = partner({ partnerId: "a", rating: 3.6 });
    const b = partner({ partnerId: "b", rating: 4.9 });
    const { ranked } = rankPartners([a, b], PHARMACY, { now: NOW });
    expect(ranked[0].partnerId).toBe("b");
  });

  it("excludes partners outside service radius", () => {
    const far = partner({ partnerId: "far", latitude: PHARMACY.latitude + 0.5 }); // ~55 km
    const smallRadius = partner({ partnerId: "small", serviceRadiusKm: 0.5 });
    const { ranked, excluded } = rankPartners([far, smallRadius], PHARMACY, { now: NOW });
    expect(ranked).toEqual([]);
    expect(excluded.every((e) => e.reason === "OUT_OF_RADIUS")).toBe(true);
    expect(pickPartner([far], PHARMACY, { now: NOW })).toBeNull();
  });

  it("without pickup geo falls back to load then rating, distance null", () => {
    const loaded = partner({ partnerId: "loaded", activeDeliveries: 1, rating: 5 });
    const idle = partner({ partnerId: "idle", activeDeliveries: 0, rating: 4 });
    const { ranked } = rankPartners([loaded, idle], { latitude: null, longitude: null }, { now: NOW });
    expect(ranked[0].partnerId).toBe("idle");
    expect(ranked[0].distanceKm).toBeNull();
    expect(ranked[0].etaMinutes).toBeNull();
  });

  it("future-dated location beyond stale window is excluded (clock skew guard)", () => {
    const skewed = partner({
      partnerId: "skewed",
      locationUpdatedAt: new Date(NOW.getTime() + 60 * 60_000),
    });
    const { ranked, excluded } = rankPartners([skewed], PHARMACY, { now: NOW });
    expect(ranked).toEqual([]);
    expect(excluded[0].reason).toBe("STALE_LOCATION");
  });
});

describe("estimateEtaMinutes", () => {
  it("scales with distance and never invents an ETA", () => {
    expect(estimateEtaMinutes(null)).toBeNull();
    expect(estimateEtaMinutes(Number.NaN)).toBeNull();
    expect(estimateEtaMinutes(0)).toBe(5);
    expect(estimateEtaMinutes(11)).toBeGreaterThan(estimateEtaMinutes(2)!);
  });
});

describe("delivery state machine", () => {
  it("allows the happy path step by step", () => {
    const path = ["ASSIGNED", "ACCEPTED", "AT_PHARMACY", "PICKED_UP", "IN_TRANSIT", "ARRIVED", "DELIVERED"];
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransition(path[i], path[i + 1])).toBe(true);
    }
  });

  it("rejects skips, backwards moves and terminal exits", () => {
    expect(canTransition("ASSIGNED", "DELIVERED")).toBe(false);
    expect(canTransition("ASSIGNED", "PICKED_UP")).toBe(false);
    expect(canTransition("IN_TRANSIT", "PICKED_UP")).toBe(false);
    expect(canTransition("DELIVERED", "ASSIGNED")).toBe(false);
    expect(canTransition("ARRIVED", "FAILED")).toBe(false);
    expect(canTransition("BOGUS", "ACCEPTED")).toBe(false);
    expect(nextDeliveryStates("DELIVERED")).toEqual([]);
  });

  it("FAILED/CANCELLED only before pickup", () => {
    expect(canTransition("ASSIGNED", "FAILED")).toBe(true);
    expect(canTransition("AT_PHARMACY", "FAILED")).toBe(true);
    expect(canTransition("PICKED_UP", "FAILED")).toBe(false);
    expect(canTransition("PICKED_UP", "CANCELLED")).toBe(false);
  });

  it("terminal/active/step helpers", () => {
    expect(isTerminalDelivery("DELIVERED")).toBe(true);
    expect(isTerminalDelivery("IN_TRANSIT")).toBe(false);
    expect(isActiveDelivery("ARRIVED")).toBe(true);
    expect(isActiveDelivery("FAILED")).toBe(false);
    expect(deliveryStepIndex("PICKED_UP")).toBe(3);
    expect(deliveryStepIndex("FAILED")).toBe(-1);
  });

  it("reassignment guard: free before pickup, admin+reason after, never terminal", () => {
    expect(canReassign("ACCEPTED", { isAdmin: false }).ok).toBe(true);
    expect(canReassign("IN_TRANSIT", { isAdmin: false }).ok).toBe(false);
    expect(canReassign("IN_TRANSIT", { isAdmin: true }).code).toBe("REASSIGN_REASON_REQUIRED");
    expect(canReassign("IN_TRANSIT", { isAdmin: true, reason: "partner phone dead" }).ok).toBe(true);
    expect(canReassign("DELIVERED", { isAdmin: true, reason: "x".repeat(10) }).ok).toBe(false);
  });
});
