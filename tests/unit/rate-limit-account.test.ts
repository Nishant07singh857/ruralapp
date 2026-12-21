import { describe, expect, it } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import {
  accountRateKey,
  normalizeAccountId,
  withRateLimit,
} from "@/lib/with-rate-limit";

// Audit item 30: login/OTP limited by IP only — shared NAT/clinic Wi-Fi
// blocked the 6th real user, and rotating IPs reset the limit. Now both
// buckets must pass: generous per-IP, strict per-account (hashed).

let seq = 0;
function loginRoute() {
  seq += 1;
  // Unique route name per test so in-memory buckets never leak across tests.
  return withRateLimit(
    {
      failClosed: true,
      limit: 30,
      windowSec: 60,
      name: `login-test-${seq}`,
      account: { limit: 5, windowSec: 60, fields: ["email"] },
    },
    async (req) => {
      const body = await req.json(); // body must survive the wrapper clone
      return NextResponse.json({ ok: true, email: body.email });
    },
  );
}

function req(ip: string, email: string) {
  return new NextRequest("http://localhost/api/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ email, password: "x" }),
  });
}

describe("IP + account rate limiting (audit 30)", () => {
  it("shared NAT: 10 different accounts from one IP all pass (old IP-only limit was 5)", async () => {
    const POST = loginRoute();
    for (let i = 0; i < 10; i++) {
      const res = await POST(req("203.0.113.7", `user${i}@example.com`), undefined);
      expect(res.status).toBe(200);
    }
  });

  it("same account: 6th attempt blocked even when IPs rotate", async () => {
    const POST = loginRoute();
    for (let i = 0; i < 5; i++) {
      const res = await POST(req(`198.51.100.${i + 1}`, "victim@example.com"), undefined);
      expect(res.status).toBe(200);
    }
    const blocked = await POST(req("198.51.100.99", "victim@example.com"), undefined);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    // A different account from that same new IP is unaffected.
    const other = await POST(req("198.51.100.99", "someone-else@example.com"), undefined);
    expect(other.status).toBe(200);
  });

  it("email case/whitespace variants share one account bucket", async () => {
    const POST = loginRoute();
    const variants = ["A@Example.com", "a@example.com", " a@example.COM ", "A@example.com", "a@EXAMPLE.com"];
    for (const email of variants) {
      expect((await POST(req("192.0.2.1", email), undefined)).status).toBe(200);
    }
    expect((await POST(req("192.0.2.2", "a@example.com"), undefined)).status).toBe(429);
  });

  it("IP bucket still stops one source flooding many accounts", async () => {
    seq += 1;
    const POST = withRateLimit(
      {
        failClosed: true,
        limit: 3,
        windowSec: 60,
        name: `flood-test-${seq}`,
        account: { limit: 5, windowSec: 60, fields: ["email"] },
      },
      async () => NextResponse.json({ ok: true }),
    );
    for (let i = 0; i < 3; i++) {
      expect((await POST(req("203.0.113.9", `flood${i}@example.com`), undefined)).status).toBe(200);
    }
    expect((await POST(req("203.0.113.9", "flood4@example.com"), undefined)).status).toBe(429);
  });

  it("phone formats share one bucket; keys carry no raw PII", () => {
    expect(normalizeAccountId("+91 98765 43210")).toBe("9876543210");
    expect(normalizeAccountId("09876543210")).toBe("9876543210");
    expect(normalizeAccountId("9876543210")).toBe("9876543210");
    const key = accountRateKey("send-otp", "Person@Example.com");
    expect(key).not.toContain("person");
    expect(key).toBe(accountRateKey("send-otp", "person@example.com"));
  });
});
