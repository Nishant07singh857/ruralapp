import { describe, expect, it, vi } from "vitest";

// Audit D-13: medicine slugs in the sitemap, indexable rows only
// (composition present, not Schedule X), lastModified from createdAt.
const hoisted = vi.hoisted(() => ({
  rows: [
    { id: "medparacetamol1", name: "Paracetamol", strength: "500mg", form: "tablet", composition: "Paracetamol", schedule: "OTC", prescriptionRequired: false, createdAt: new Date("2026-01-02T00:00:00Z") },
    { id: "medschedulex001", name: "Restricted", strength: "10mg", form: "tablet", composition: "Something", schedule: "X", prescriptionRequired: true, createdAt: new Date("2026-01-03T00:00:00Z") },
  ],
  where: null as unknown,
}));
vi.mock("@/lib/db", () => ({
  db: {
    medicine: {
      findMany: async (args: { where: unknown }) => {
        hoisted.where = args.where;
        return hoisted.rows;
      },
    },
  },
}));

describe("fetchMedicineSitemapEntries", () => {
  it("returns canonical slugs for indexable medicines, excludes Schedule X", async () => {
    const { fetchMedicineSitemapEntries } = await import("@/lib/generic-substitutes-server");
    const entries = await fetchMedicineSitemapEntries();
    expect(hoisted.where).toEqual({ composition: { not: null } });
    expect(entries).toHaveLength(1);
    expect(entries[0].slug).toBe("paracetamol-500mg-tablet--medparacetamol1");
    expect(entries[0].lastModified.toISOString()).toBe("2026-01-02T00:00:00.000Z");
  });
});
