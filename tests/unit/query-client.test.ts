import { describe, expect, it } from "vitest";
import { makeQueryClient, shouldRetry } from "@/lib/query/client";
import { queryKeys } from "@/lib/query/keys";

// Rural-connectivity React Query defaults: retry transient failures only,
// never 4xx; mutations never auto-retry (duplicate-order risk).

describe("shouldRetry", () => {
  it("never retries 4xx", () => {
    for (const status of [400, 401, 403, 404, 422]) {
      expect(shouldRetry(0, { status })).toBe(false);
    }
  });

  it("retries network errors and 5xx up to 2 times", () => {
    expect(shouldRetry(0, new Error("Network error"))).toBe(true);
    expect(shouldRetry(1, { status: 503 })).toBe(true);
    expect(shouldRetry(2, { status: 503 })).toBe(false);
    expect(shouldRetry(2, new Error("Network error"))).toBe(false);
  });
});

describe("makeQueryClient defaults", () => {
  it("sets rural-sane query/mutation defaults", () => {
    const client = makeQueryClient();
    const defaults = client.getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(60_000);
    expect(defaults.queries?.gcTime).toBe(30 * 60_000);
    expect(defaults.queries?.refetchOnReconnect).toBe(true);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.mutations?.retry).toBe(false);
  });
});

describe("queryKeys factory", () => {
  it("detail/list keys nest under the resource key for invalidation", () => {
    expect(queryKeys.orders.list('u1').slice(0, 1)).toEqual([...queryKeys.orders.all]);
    expect(queryKeys.orders.detail("u1", "o1")).toEqual(["orders", "u1", "detail", "o1"]);
    expect(queryKeys.medicineRequests.list("u1")).toEqual(["medicine-requests", "u1", "list"]);
    expect(queryKeys.pharmacies.list({ verifiedOnly: true })).toEqual([
      "pharmacies",
      "list",
      { verifiedOnly: true },
    ]);
  });
});
