import { describe, expect, it } from "vitest";
import {
  countTablesInArchiveListing,
  evaluateBackupReport,
  parseBackupReport,
  type BackupReport,
} from "@/lib/backup-verify";

// DR backup verification verdicts (partition E). Pure logic only.

const NOW = new Date("2026-12-12T12:00:00Z");

const good: BackupReport = {
  file: "ruralapp-20261212T020000Z.dump",
  sizeBytes: 4_200_000,
  completedAt: "2026-12-12T02:00:00Z",
  archiveListOk: true,
  tableCount: 65,
  checksumOk: true,
  scratchRestoreOk: true,
};

describe("evaluateBackupReport", () => {
  it("fresh, complete report passes with no problems or warnings", () => {
    const v = evaluateBackupReport(good, NOW);
    expect(v.ok).toBe(true);
    expect(v.ageHours).toBeCloseTo(10);
    expect(v.problems).toEqual([]);
    expect(v.warnings).toEqual([]);
  });

  it("stale backup (>26h) fails — schedule broken", () => {
    const v = evaluateBackupReport({ ...good, completedAt: "2026-12-10T02:00:00Z" }, NOW);
    expect(v.ok).toBe(false);
    expect(v.problems.join(" ")).toMatch(/old/);
  });

  it("tiny dump, unreadable archive, few tables each fail", () => {
    expect(evaluateBackupReport({ ...good, sizeBytes: 500 }, NOW).ok).toBe(false);
    expect(evaluateBackupReport({ ...good, archiveListOk: false }, NOW).ok).toBe(false);
    expect(evaluateBackupReport({ ...good, tableCount: 3 }, NOW).ok).toBe(false);
  });

  it("checksum mismatch and failed scratch restore fail", () => {
    expect(evaluateBackupReport({ ...good, checksumOk: false }, NOW).ok).toBe(false);
    expect(evaluateBackupReport({ ...good, scratchRestoreOk: false }, NOW).ok).toBe(false);
  });

  it("unchecked checksum/scratch are warnings, not failures", () => {
    const { checksumOk: _c, scratchRestoreOk: _s, ...rest } = good;
    const v = evaluateBackupReport(rest, NOW);
    expect(v.ok).toBe(true);
    expect(v.warnings).toHaveLength(2);
  });

  it("invalid/future timestamps fail", () => {
    expect(evaluateBackupReport({ ...good, completedAt: "not-a-date" }, NOW).ok).toBe(false);
    expect(
      evaluateBackupReport({ ...good, completedAt: "2026-12-13T12:00:00Z" }, NOW).ok
    ).toBe(false);
  });
});

describe("countTablesInArchiveListing", () => {
  it("counts TABLE and TABLE DATA entries, ignores other objects", () => {
    const listing = [
      "; Archive created at 2026-12-12",
      '101; 1259 16384 TABLE public "User" rural',
      '102; 0 16384 TABLE DATA public "User" rural',
      '103; 1259 16385 TABLE public "Order" rural',
      "104; 2606 16386 FK CONSTRAINT public orders_fk rural",
      "105; 1259 16387 INDEX public orders_idx rural",
    ].join("\n");
    expect(countTablesInArchiveListing(listing)).toBe(3);
  });
});

describe("parseBackupReport", () => {
  it("accepts a well-formed report, keeps optional booleans", () => {
    expect(parseBackupReport(good)).toEqual(good);
  });

  it("rejects paths, missing fields, wrong types", () => {
    expect(parseBackupReport({ ...good, file: "/etc/passwd" })).toHaveProperty("error");
    expect(parseBackupReport({ file: "x.dump" })).toHaveProperty("error");
    expect(parseBackupReport(null)).toHaveProperty("error");
    expect(parseBackupReport({ ...good, archiveListOk: "yes" })).toHaveProperty("error");
  });
});
