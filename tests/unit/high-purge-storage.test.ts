import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import {
  countStoragePurgePending,
  dedupeTargets,
  enqueueStoragePurges,
  parseStorageRef,
  purgeBackoffMs,
  runStoragePurgeWorker,
  STORAGE_PURGE_MAX_ATTEMPTS,
} from "@/lib/storage-purge";

const root = path.resolve(__dirname, "../..");

// In-memory fake of the two delegates the worker uses (DomainEvent
// outbox + AuditLog), with CAS semantics on payload equality.
function fakeDb() {
  const events: any[] = [];
  const audits: any[] = [];
  let seq = 0;
  const db = {
    domainEvent: {
      create: async ({ data }: any) => {
        const row = { id: `ev${++seq}`, processedAt: null, createdAt: new Date(seq), ...data };
        events.push(row);
        return row;
      },
      findMany: async ({ where, take }: any) =>
        events
          .filter((e) => e.eventType === where.eventType && e.processedAt === where.processedAt)
          .slice(0, take),
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const e of events) {
          if (e.id !== where.id) continue;
          if ("processedAt" in where && e.processedAt !== where.processedAt) continue;
          if ("payload" in where && e.payload !== where.payload) continue;
          Object.assign(e, data);
          count++;
        }
        return { count };
      },
      count: async ({ where }: any) =>
        events.filter((e) => e.eventType === where.eventType && e.processedAt === where.processedAt).length,
    },
    auditLog: {
      create: async ({ data }: any) => { audits.push(data); return data; },
    },
  };
  return { db, events, audits };
}

describe("storage purge: ref parsing + enqueue", () => {
  it("parses private://, plain keys, supabase URLs; legacy URL unresolved", () => {
    expect(parseStorageRef("private://lab-reports/u1/r.pdf", "x", "lab-report"))
      .toEqual({ bucket: "lab-reports", key: "u1/r.pdf", kind: "lab-report" });
    expect(parseStorageRef("u1/rx.jpg", "prescriptions", "prescription"))
      .toEqual({ bucket: "prescriptions", key: "u1/rx.jpg", kind: "prescription" });
    expect(parseStorageRef(
      "https://x.supabase.co/storage/v1/object/public/prescriptions/u1/a.jpg", "x", "prescription",
    )).toEqual({ bucket: "prescriptions", key: "u1/a.jpg", kind: "prescription" });
    const legacy = parseStorageRef("https://example.com/old.jpg", "prescriptions", "prescription");
    expect(legacy?.kind).toBe("legacy-unresolved");
    expect(legacy?.bucket).toBeNull();
    expect(parseStorageRef(null, "b", "lab-report")).toBeNull();
    expect(parseStorageRef("  ", "b", "lab-report")).toBeNull();
  });

  it("enqueue dedupes bucket+key and counts as pending", async () => {
    const { db, events } = fakeDb();
    const n = await enqueueStoragePurges(db, dedupeTargets([
      { bucket: "prescriptions", key: "u/a.jpg", kind: "prescription" },
      { bucket: "prescriptions", key: "u/a.jpg", kind: "prescription-document" },
      { bucket: "lab-reports", key: "u/r.pdf", kind: "lab-report" },
      { bucket: "delivery-proof", key: "o/p.jpg", kind: "delivery-proof" },
      { bucket: "insurance-docs", key: "c/d.pdf", kind: "insurance-document" },
    ]), "admin1");
    expect(n).toBe(4);
    expect(events).toHaveLength(4);
    expect(await countStoragePurgePending(db)).toBe(4);
  });

  it("backoff doubles and caps at 24h", () => {
    expect(purgeBackoffMs(1)).toBe(60_000);
    expect(purgeBackoffMs(2)).toBe(120_000);
    expect(purgeBackoffMs(30)).toBe(24 * 3600_000);
  });
});

describe("storage purge: worker drains / retries / stays visible", () => {
  it("success drains pending to zero, scrubs key, audits", async () => {
    const { db, events, audits } = fakeDb();
    await enqueueStoragePurges(db, [
      { bucket: "prescriptions", key: "u/a.jpg", kind: "prescription" },
      { bucket: "lab-reports", key: "u/r.pdf", kind: "lab-report" },
    ], "admin1");
    const del = vi.fn(async () => {});
    const res = await runStoragePurgeWorker(db, { deleteObject: del, now: new Date() });
    expect(res).toMatchObject({ succeeded: 2, failed: 0, pending: 0 });
    expect(del).toHaveBeenCalledWith("prescriptions", "u/a.jpg");
    expect(await countStoragePurgePending(db)).toBe(0);
    for (const e of events) {
      expect(e.processedAt).toBeTruthy();
      expect(JSON.parse(e.payload).key).toBeNull(); // key scrubbed after purge
    }
    expect(audits.map((a) => a.action)).toEqual(["STORAGE_PURGE_SUCCEEDED", "STORAGE_PURGE_SUCCEEDED"]);
    // audit carries hash, never the raw key
    expect(JSON.stringify(audits)).not.toContain("u/a.jpg");
  });

  it("failure stays queued with backoff, not retried before due, then succeeds", async () => {
    const { db, events, audits } = fakeDb();
    await enqueueStoragePurges(db, [
      { bucket: "insurance-docs", key: "c/d.pdf", kind: "insurance-document" },
    ], "admin1");
    const t0 = new Date("2026-12-16T10:00:00Z");
    const fail = vi.fn(async () => { throw new Error("storage 503"); });
    const r1 = await runStoragePurgeWorker(db, { deleteObject: fail, now: t0 });
    expect(r1).toMatchObject({ succeeded: 0, failed: 1, pending: 1 });
    const payload = JSON.parse(events[0].payload);
    expect(payload.attempts).toBe(1);
    expect(payload.lastError).toContain("503");
    expect(new Date(payload.nextAttemptAt).getTime()).toBe(t0.getTime() + 60_000);
    expect(audits[0].action).toBe("STORAGE_PURGE_FAILED");

    // Not due yet: skipped, still pending/visible.
    const ok = vi.fn(async () => {});
    const r2 = await runStoragePurgeWorker(db, { deleteObject: ok, now: new Date(t0.getTime() + 30_000) });
    expect(r2).toMatchObject({ succeeded: 0, skippedNotDue: 1, pending: 1 });
    expect(ok).not.toHaveBeenCalled();

    // Due: drains to zero.
    const r3 = await runStoragePurgeWorker(db, { deleteObject: ok, now: new Date(t0.getTime() + 61_000) });
    expect(r3).toMatchObject({ succeeded: 1, pending: 0 });
  });

  it("exhausted attempts go DEAD but stay pending/visible; unresolved legacy too", async () => {
    const { db, events, audits } = fakeDb();
    await enqueueStoragePurges(db, [
      { bucket: "delivery-proof", key: "o/p.jpg", kind: "delivery-proof" },
      { bucket: null, key: null, kind: "legacy-unresolved", unresolvedRef: "https://example.com/x.jpg" },
    ], "admin1");
    const fail = vi.fn(async () => { throw new Error("down"); });
    let now = new Date("2026-12-16T10:00:00Z");
    for (let i = 0; i < STORAGE_PURGE_MAX_ATTEMPTS; i++) {
      await runStoragePurgeWorker(db, { deleteObject: fail, now });
      now = new Date(now.getTime() + 25 * 3600_000);
    }
    const statuses = events.map((e) => JSON.parse(e.payload).status).sort();
    expect(statuses).toEqual(["DEAD", "DEAD"]);
    expect(await countStoragePurgePending(db)).toBe(2); // never hidden
    expect(audits.some((a) => a.action === "STORAGE_PURGE_DEAD")).toBe(true);
    // DEAD rows are not retried.
    const calls = fail.mock.calls.length;
    const res = await runStoragePurgeWorker(db, { deleteObject: fail, now });
    expect(fail.mock.calls.length).toBe(calls);
    expect(res.pending).toBe(2);
  });
});

describe("storage purge: wiring (erasure enqueue + cron route fail-closed)", () => {
  it("erasure enqueues in-transaction for Rx/lab/insurance/proof", () => {
    const src = readFileSync(path.join(root, "src/lib/data-rights.ts"), "utf8");
    expect(src).toContain("enqueueStoragePurges(tx, purgeTargets, admin.userId)");
    for (const kind of ["'prescription'", "'prescription-document'", "'lab-report'",
      "'lab-report-version'", "'insurance-document'", "'delivery-proof'"]) {
      expect(src, kind).toContain(kind);
    }
  });

  it("cron route requires CRON_SECRET (fail-closed) like other system routes", () => {
    const src = readFileSync(path.join(root, "src/app/api/v1/system/storage-purge/route.ts"), "utf8");
    expect(src).toContain("process.env.CRON_SECRET");
    expect(src).toContain("status: 503");
    expect(src).toContain("x-cron-secret");
    expect(src).toContain("timingSafeEqual");
    expect(src).toContain("runStoragePurgeWorker");
    expect(src).toContain("deletePrivateObject");
  });

  it("storage abstraction has an idempotent delete", () => {
    const src = readFileSync(path.join(root, "src/lib/storage.ts"), "utf8");
    expect(src).toContain("export async function deletePrivateObject");
    expect(src).toContain("ENOENT");
  });
});
