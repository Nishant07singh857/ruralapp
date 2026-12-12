import { describe, expect, it, vi } from "vitest";
import {
  decideFromCount,
  memoryRateLimit,
  rateLimit,
  rateLimitAsync,
  resetRateLimit,
  type RateLimitRedisClient,
} from "@/lib/rate-limit";

// Redis rate-limit adapter (partition E): fixed window, env-gated backend,
// fail-closed option for auth endpoints. Fake client — no real Redis.

const T0 = 1_800_000_000_000;

function fakeRedis(startCount = 0): RateLimitRedisClient & { calls: string[] } {
  let count = startCount;
  const calls: string[] = [];
  return {
    calls,
    async eval(_script, _numKeys, key, windowMs) {
      calls.push(key);
      count += 1;
      return [count, Number(windowMs)];
    },
  };
}

const brokenRedis: RateLimitRedisClient = {
  async eval() {
    throw new Error("ECONNREFUSED");
  },
};

describe("decideFromCount", () => {
  it("allows up to the limit, then denies with remaining 0", () => {
    expect(decideFromCount(1, 5, 60_000, "redis")).toMatchObject({ allowed: true, remaining: 4 });
    expect(decideFromCount(5, 5, 60_000, "redis")).toMatchObject({ allowed: true, remaining: 0 });
    expect(decideFromCount(6, 5, 60_000, "redis")).toMatchObject({ allowed: false, remaining: 0 });
  });
});

describe("memoryRateLimit", () => {
  it("fixed window resets after windowSec", () => {
    resetRateLimit("test:mem");
    expect(memoryRateLimit("test:mem", 2, 60, T0).allowed).toBe(true);
    expect(memoryRateLimit("test:mem", 2, 60, T0 + 1_000).allowed).toBe(true);
    expect(memoryRateLimit("test:mem", 2, 60, T0 + 2_000).allowed).toBe(false);
    expect(memoryRateLimit("test:mem", 2, 60, T0 + 61_000).allowed).toBe(true);
  });

  it("legacy sync rateLimit still works", () => {
    resetRateLimit("test:legacy");
    expect(rateLimit("test:legacy", 1, 60)).toBe(true);
    expect(rateLimit("test:legacy", 1, 60)).toBe(false);
  });
});

describe("rateLimitAsync with Redis", () => {
  it("uses the Redis backend and namespaces keys with rl:", async () => {
    const client = fakeRedis();
    const d = await rateLimitAsync("login:1.2.3.4", 5, 60, { client });
    expect(d).toMatchObject({ allowed: true, remaining: 4, backend: "redis", resetInSec: 60 });
    expect(client.calls).toEqual(["rl:login:1.2.3.4"]);
  });

  it("denies when the shared count exceeds the limit", async () => {
    const client = fakeRedis(5);
    const d = await rateLimitAsync("login:1.2.3.4", 5, 60, { client });
    expect(d.allowed).toBe(false);
    expect(d.backend).toBe("redis");
  });
});

describe("rateLimitAsync failure policy", () => {
  it("unconfigured Redis falls back to in-memory with a warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    resetRateLimit("test:fallback");
    const d = await rateLimitAsync("test:fallback", 5, 60, { client: null, now: T0 });
    expect(d).toMatchObject({ allowed: true, backend: "memory" });
    warn.mockRestore();
  });

  it("requireRedis + unconfigured = deny (fail closed)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = await rateLimitAsync("login:x", 5, 60, { client: null, requireRedis: true });
    expect(d).toMatchObject({ allowed: false, backend: "denied-unavailable" });
    err.mockRestore();
  });

  it("failClosed + Redis error = deny (auth endpoints)", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = await rateLimitAsync("login:x", 5, 60, { client: brokenRedis, failClosed: true });
    expect(d).toMatchObject({ allowed: false, backend: "denied-unavailable" });
    err.mockRestore();
  });

  it("default + Redis error = in-memory fallback (fail open to limiter, not to unlimited)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    resetRateLimit("test:errfallback");
    const d = await rateLimitAsync("test:errfallback", 1, 60, {
      client: brokenRedis,
      now: T0,
    });
    expect(d).toMatchObject({ allowed: true, backend: "memory" });
    const d2 = await rateLimitAsync("test:errfallback", 1, 60, {
      client: brokenRedis,
      now: T0 + 1_000,
    });
    expect(d2.allowed).toBe(false); // memory limiter still enforced
    warn.mockRestore();
  });
});
