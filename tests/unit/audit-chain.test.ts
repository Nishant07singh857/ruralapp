import { describe, expect, it } from "vitest";
import {
  GENESIS_HASH,
  computeAuditHash,
  verifyChain,
  type ChainedAuditRow,
} from "@/lib/audit-chain";
import { isTokenVersionCurrent, toDeviceView } from "@/lib/session-revocation";

function buildChain(n: number): ChainedAuditRow[] {
  const rows: ChainedAuditRow[] = [];
  let prev = GENESIS_HASH;
  for (let i = 0; i < n; i++) {
    const fields = {
      actorId: `admin-${i}`,
      actorRole: "ADMIN",
      action: `ACTION_${i}`,
      resourceType: "Pharmacy",
      resourceId: `ph-${i}`,
      metadata: JSON.stringify({ i }),
      ipAddress: "10.0.0.1",
      createdAt: new Date(1_700_000_000_000 + i * 1000).toISOString(),
    };
    const hash = computeAuditHash(prev, fields);
    rows.push({ id: `row-${i}`, ...fields, prevHash: prev, hash });
    prev = hash;
  }
  return rows;
}

describe("audit hash chain", () => {
  it("verifies a clean chain and reports head hash", () => {
    const rows = buildChain(10);
    const v = verifyChain(rows);
    expect(v).toMatchObject({ ok: true, checked: 10, reason: "ok" });
    expect(v.headHash).toBe(rows[9].hash);
  });
  it("detects edited historical row (tamper)", () => {
    const rows = buildChain(10);
    rows[4] = { ...rows[4], action: "ACTION_FORGED" };
    const v = verifyChain(rows);
    expect(v.ok).toBe(false);
    expect(v.firstBadIndex).toBe(4);
    expect(v.reason).toBe("hash_mismatch");
  });
  it("detects deleted row (prev-hash break)", () => {
    const rows = buildChain(10).filter((_, i) => i !== 5);
    const v = verifyChain(rows);
    expect(v.ok).toBe(false);
    expect(v.reason).toBe("prev_hash_mismatch");
  });
  it("detects reordering", () => {
    const rows = buildChain(6);
    [rows[2], rows[3]] = [rows[3], rows[2]];
    expect(verifyChain(rows).ok).toBe(false);
  });
  it("missing hash fails; legacy prefix only when explicitly allowed", () => {
    const rows = buildChain(3);
    const legacy: ChainedAuditRow = { ...rows[0], id: "legacy", prevHash: null, hash: null };
    expect(verifyChain([legacy, ...rows]).reason).toBe("missing_hash");
    // With prefix allowed, chain must still anchor at genesis after it.
    expect(verifyChain([legacy, ...rows], { allowLegacyPrefix: true }).ok).toBe(true);
  });
  it("window verification anchors at a known head", () => {
    const rows = buildChain(10);
    const v = verifyChain(rows.slice(5), { startPrevHash: rows[4].hash! });
    expect(v.ok).toBe(true);
    expect(verifyChain(rows.slice(5), { startPrevHash: GENESIS_HASH }).ok).toBe(false);
  });
  it("empty chain is ok with genesis head", () => {
    expect(verifyChain([])).toMatchObject({ ok: true, checked: 0, headHash: GENESIS_HASH });
  });
});

describe("token version revocation decision", () => {
  it("current claim passes, older claim is revoked", () => {
    expect(isTokenVersionCurrent(3, 3).ok).toBe(true);
    expect(isTokenVersionCurrent(2, 3)).toEqual({ ok: false, reason: "revoked" });
    expect(isTokenVersionCurrent(4, 3).ok).toBe(false);
  });
  it("legacy token without tv passes only if never revoked", () => {
    expect(isTokenVersionCurrent(undefined, 0).ok).toBe(true);
    expect(isTokenVersionCurrent(undefined, 1).ok).toBe(false);
  });
  it("corrupt claim/state fails closed", () => {
    expect(isTokenVersionCurrent("3", 3).ok).toBe(false);
    expect(isTokenVersionCurrent(0, -1).ok).toBe(false);
    expect(isTokenVersionCurrent(1.5, 1).ok).toBe(false);
  });
  it("device view never exposes fcmToken", () => {
    const view = toDeviceView({
      id: "d1",
      deviceId: "abc",
      deviceType: "android",
      fcmToken: "secret-push-token",
      lastActiveAt: new Date(),
      createdAt: new Date(),
    });
    expect(JSON.stringify(view)).not.toContain("secret-push-token");
    expect(view.hasPushToken).toBe(true);
  });
});
