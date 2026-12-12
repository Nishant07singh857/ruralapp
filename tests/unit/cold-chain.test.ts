import { describe, expect, it } from "vitest";
import {
  assessReading,
  coldChainDispatchBlockReason,
  coldChainRequirement,
  evaluateEvidenceChain,
  evaluateExcursions,
  isPrivateEvidenceRef,
  makeEvidenceRef,
  orderColdChainRequirement,
  quarantineTransitionBlockReason,
  sniffEvidencePhoto,
  type EvidenceEntry,
} from "@/lib/cold-chain";

// Cold chain (Partition B). Fail-closed: flagged-but-unconfigured blocks,
// badge only on a complete clean evidence chain, pharmacist release does
// not restore the badge, public photo URLs never count as evidence.

const NOW = new Date("2026-12-12T12:00:00Z");
const insulin = { requiresColdChain: true, storageMinC: 2, storageMaxC: 8 };

describe("coldChainRequirement", () => {
  it("not required for plain OTC medicine", () => {
    const r = coldChainRequirement({ requiresColdChain: false });
    expect(r.required).toBe(false);
    expect(r.configError).toBeNull();
  });

  it("flagged with valid range is required with that range", () => {
    const r = coldChainRequirement(insulin);
    expect(r).toMatchObject({ required: true, minC: 2, maxC: 8, rangeSource: "medicine", configError: null });
  });

  it("flagged without range is a config error (fail closed)", () => {
    const r = coldChainRequirement({ requiresColdChain: true });
    expect(r.required).toBe(true);
    expect(r.configError).toMatch(/no valid storage range/);
  });

  it("stated range implies requirement even when flag is false", () => {
    expect(coldChainRequirement({ requiresColdChain: false, storageMinC: 2, storageMaxC: 8 }).required).toBe(true);
  });

  it("partial / inverted / Fahrenheit-looking ranges are config errors", () => {
    expect(coldChainRequirement({ storageMinC: 2 }).configError).toBeTruthy();
    expect(coldChainRequirement({ storageMinC: 8, storageMaxC: 2 }).configError).toBeTruthy();
    expect(coldChainRequirement({ storageMinC: 36, storageMaxC: 46 }).configError).toBeTruthy();
  });

  it("batch range overrides medicine range; batch flag adds requirement", () => {
    const r = coldChainRequirement(insulin, { storageMinC: 2, storageMaxC: 6 });
    expect(r).toMatchObject({ maxC: 6, rangeSource: "batch" });
    expect(coldChainRequirement({}, { requiresColdChain: true }).configError).toBeTruthy();
  });
});

describe("assessReading / evaluateExcursions", () => {
  it("classifies in-range, high, low with deviation", () => {
    expect(assessReading({ tempC: 5, minC: 2, maxC: 8 }).assessment).toBe("IN_RANGE");
    expect(assessReading({ tempC: 8, minC: 2, maxC: 8 }).assessment).toBe("IN_RANGE");
    expect(assessReading({ tempC: 11.5, minC: 2, maxC: 8 })).toMatchObject({ assessment: "EXCURSION_HIGH", deviationC: 3.5 });
    expect(assessReading({ tempC: 0, minC: 2, maxC: 8 })).toMatchObject({ assessment: "EXCURSION_LOW", deviationC: 2 });
  });

  it("rejects implausible and future readings; unknown range is not in-range", () => {
    expect(assessReading({ tempC: 99, minC: 2, maxC: 8 }).assessment).toBe("INVALID_READING");
    expect(assessReading({ tempC: "warm" as never, minC: 2, maxC: 8 }).assessment).toBe("INVALID_READING");
    expect(assessReading({ tempC: 5, minC: 2, maxC: 8, recordedAt: "2026-12-12T13:00:00Z", now: NOW }).assessment).toBe("INVALID_READING");
    expect(assessReading({ tempC: 5, minC: null, maxC: null }).assessment).toBe("UNKNOWN_RANGE");
  });

  it("severity ladder by deviation and episode duration", () => {
    const mk = (tempC: number, at: string) => ({ tempC, recordedAt: at });
    expect(evaluateExcursions([mk(5, "2026-12-12T10:00:00Z")], { minC: 2, maxC: 8 }, NOW).severity).toBe("NONE");
    expect(evaluateExcursions([mk(9, "2026-12-12T11:50:00Z")], { minC: 2, maxC: 8 }, NOW).severity).toBe("MINOR");
    expect(evaluateExcursions([mk(11, "2026-12-12T11:50:00Z")], { minC: 2, maxC: 8 }, NOW).severity).toBe("MAJOR");
    const long = evaluateExcursions(
      [mk(9, "2026-12-12T06:00:00Z"), mk(5, "2026-12-12T11:00:00Z")],
      { minC: 2, maxC: 8 }, NOW,
    );
    expect(long).toMatchObject({ severity: "CRITICAL", longestEpisodeMinutes: 300, currentlyOutOfRange: false });
  });
});

describe("quarantine workflow", () => {
  it("excursion quarantines; only pharmacist releases/discards with rationale", () => {
    expect(quarantineTransitionBlockReason({ from: "OK", to: "QUARANTINED", actor: "system" })).toBeNull();
    expect(quarantineTransitionBlockReason({ from: "OK", to: "QUARANTINED", actor: "patient" })).toMatch(/Only pharmacy/);
    expect(quarantineTransitionBlockReason({ from: "QUARANTINED", to: "RELEASED", actor: "admin", rationale: "ok", latestAssessment: "IN_RANGE" })).toMatch(/Only a pharmacist/);
    expect(quarantineTransitionBlockReason({ from: "QUARANTINED", to: "RELEASED", actor: "pharmacist", latestAssessment: "IN_RANGE" })).toMatch(/rationale/);
    expect(quarantineTransitionBlockReason({ from: "QUARANTINED", to: "RELEASED", actor: "pharmacist", rationale: "stable", latestAssessment: "EXCURSION_HIGH" })).toMatch(/not back in range/);
    expect(quarantineTransitionBlockReason({ from: "QUARANTINED", to: "RELEASED", actor: "pharmacist", rationale: "stable 2h, manufacturer guidance", latestAssessment: "IN_RANGE" })).toBeNull();
    expect(quarantineTransitionBlockReason({ from: "QUARANTINED", to: "DISCARDED", actor: "pharmacist", rationale: "potency risk" })).toBeNull();
    expect(quarantineTransitionBlockReason({ from: "DISCARDED", to: "RELEASED", actor: "pharmacist", rationale: "x", latestAssessment: "IN_RANGE" })).toMatch(/cannot change/);
    expect(quarantineTransitionBlockReason({ from: "RELEASED", to: "QUARANTINED", actor: "system" })).toBeNull();
  });
});

const entry = (checkpoint: string, at: string, tempC = 5): EvidenceEntry => ({
  checkpoint, tempC, recordedAt: at, recordedBy: "user-1", source: "MANUAL",
  photoRef: makeEvidenceRef(`evidence/order-1/${checkpoint}.jpg`),
});
const cleanChain: EvidenceEntry[] = [
  entry("STORAGE", "2026-12-12T08:00:00Z"),
  entry("DISPATCH", "2026-12-12T09:00:00Z"),
  entry("HANDOVER", "2026-12-12T10:00:00Z", 6),
];

describe("evaluateEvidenceChain / badge", () => {
  const req = coldChainRequirement(insulin);

  it("complete clean chain earns the badge", () => {
    const r = evaluateEvidenceChain({ requirement: req, entries: cleanChain, now: NOW });
    expect(r).toMatchObject({ required: true, complete: true, badge: true, missingCheckpoints: [] });
  });

  it("missing checkpoint, missing photo, public photo URL: no badge", () => {
    expect(evaluateEvidenceChain({ requirement: req, entries: cleanChain.slice(0, 2), now: NOW }))
      .toMatchObject({ badge: false, missingCheckpoints: ["HANDOVER"] });
    const noPhoto = cleanChain.map((e) => e.checkpoint === "DISPATCH" ? { ...e, photoRef: null } : e);
    expect(evaluateEvidenceChain({ requirement: req, entries: noPhoto, now: NOW }).badge).toBe(false);
    const publicPhoto = cleanChain.map((e) => e.checkpoint === "DISPATCH" ? { ...e, photoRef: "https://example.com/x.jpg" } : e);
    expect(evaluateEvidenceChain({ requirement: req, entries: publicPhoto, now: NOW }).badge).toBe(false);
  });

  it("any excursion anywhere breaks the badge, even if pharmacist-released", () => {
    const withExcursion = [...cleanChain, entry("STORAGE", "2026-12-12T07:00:00Z", 14)];
    expect(evaluateEvidenceChain({ requirement: req, entries: withExcursion, now: NOW }).badge).toBe(false);
    expect(evaluateEvidenceChain({ requirement: req, entries: cleanChain, quarantineStatus: "RELEASED", now: NOW }).badge).toBe(false);
    expect(evaluateEvidenceChain({ requirement: req, entries: cleanChain, quarantineStatus: "QUARANTINED", now: NOW }).badge).toBe(false);
  });

  it("stale storage reading and out-of-order chain: no badge", () => {
    const stale = [entry("STORAGE", "2026-12-11T08:00:00Z"), entry("DISPATCH", "2026-12-12T09:00:00Z"), entry("HANDOVER", "2026-12-12T10:00:00Z")];
    expect(evaluateEvidenceChain({ requirement: req, entries: stale, now: NOW }).reasons.join()).toMatch(/stale/);
    const swapped = [entry("STORAGE", "2026-12-12T08:00:00Z"), entry("DISPATCH", "2026-12-12T10:00:00Z"), entry("HANDOVER", "2026-12-12T09:00:00Z")];
    expect(evaluateEvidenceChain({ requirement: req, entries: swapped, now: NOW }).badge).toBe(false);
  });

  it("not required: no badge, no reasons; config error: no badge", () => {
    expect(evaluateEvidenceChain({ requirement: coldChainRequirement({}), entries: [], now: NOW }))
      .toMatchObject({ required: false, badge: false, reasons: [] });
    const bad = coldChainRequirement({ requiresColdChain: true });
    expect(evaluateEvidenceChain({ requirement: bad, entries: cleanChain, now: NOW }).badge).toBe(false);
  });

  it("private ref parsing rejects traversal and foreign buckets", () => {
    expect(isPrivateEvidenceRef(makeEvidenceRef("evidence/o/1.jpg"))).toBe(true);
    expect(isPrivateEvidenceRef("private://cold-chain-evidence/../secret")).toBe(false);
    expect(isPrivateEvidenceRef("private://lab-reports/x.pdf")).toBe(false);
    expect(isPrivateEvidenceRef(null)).toBe(false);
  });

  it("photo sniff accepts images only", () => {
    expect(sniffEvidencePhoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe("jpg");
    expect(sniffEvidencePhoto(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
  });
});

describe("orderColdChainRequirement", () => {
  it("intersects item ranges; incompatible ranges are a config error", () => {
    const r = orderColdChainRequirement([
      { medicine: insulin },
      { medicine: { requiresColdChain: true, storageMinC: 0, storageMaxC: 6 } },
      { medicine: {} },
    ]);
    expect(r).toMatchObject({ required: true, minC: 2, maxC: 6, configError: null });
    const bad = orderColdChainRequirement([
      { medicine: insulin },
      { medicine: { requiresColdChain: true, storageMinC: -25, storageMaxC: -15 } },
    ]);
    expect(bad.configError).toMatch(/incompatible/);
    expect(orderColdChainRequirement([{ medicine: {} }]).required).toBe(false);
  });
});

describe("coldChainDispatchBlockReason", () => {
  it("blocks config error, quarantine, missing dispatch evidence; ignores OTC", () => {
    const req = coldChainRequirement(insulin);
    expect(coldChainDispatchBlockReason([{ name: "Insulin", requirement: req, quarantineStatus: "QUARANTINED" }])).toMatch(/QUARANTINED/);
    expect(coldChainDispatchBlockReason([{ name: "Insulin", requirement: coldChainRequirement({ requiresColdChain: true }) }])).toMatch(/no valid storage range/);
    expect(coldChainDispatchBlockReason([{ name: "Insulin", requirement: req }], { requireDispatchEvidence: true })).toMatch(/DISPATCH/);
    expect(coldChainDispatchBlockReason([{ name: "Insulin", requirement: req, hasDispatchEvidence: true }], { requireDispatchEvidence: true })).toBeNull();
    expect(coldChainDispatchBlockReason([{ name: "Paracetamol", requirement: coldChainRequirement({}) }])).toBeNull();
  });
});
