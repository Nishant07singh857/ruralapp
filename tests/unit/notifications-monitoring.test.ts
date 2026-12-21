// Audit items 49/50/55/56/57/59/60 — notification opt-out, retry queue,
// FCM push-send, logger redaction, audit pagination, DB size.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";

const dbState = vi.hoisted(() => ({
  user: null as any,
  outboxRows: [] as any[],
  outboxUpdates: [] as any[],
  auditTotal: 0,
  auditItems: [] as any[],
  auditWhere: null as any,
}));

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findUnique: vi.fn(async () => dbState.user),
      update: vi.fn(async () => dbState.user),
    },
    notificationOutbox: {
      findMany: vi.fn(async () => dbState.outboxRows),
      update: vi.fn(async (args: any) => {
        dbState.outboxUpdates.push(args);
        return {};
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
      create: vi.fn(async () => ({ id: "outbox-1" })),
    },
    auditLog: {
      count: vi.fn(async (args: any) => {
        dbState.auditWhere = args.where;
        return dbState.auditTotal;
      }),
      findMany: vi.fn(async () => dbState.auditItems),
      create: vi.fn(async () => ({})),
    },
  },
}));

vi.mock("@/lib/api", () => ({
  ok: (data: unknown, status = 200) => ({ status, data }),
  badRequest: (message: string) => ({ status: 400, message }),
  unauthorized: (message: string) => ({ status: 401, message }),
  getSession: vi.fn(async () => ({ userId: "admin-1", role: "ADMIN" })),
  roleGate: vi.fn(async () => ({ session: { userId: "admin-1", role: "ADMIN" } })),
}));

import {
  classifyNotificationType,
  createUnsubscribeToken,
  shouldDeliver,
  verifyUnsubscribeToken,
} from "@/lib/notifications/preferences";
import { backoffMs, isRetryableError, withRetry, RETRY_MAX_MS } from "@/lib/notifications/retry";
import { payloadHasSecret, processDueOutbox } from "@/lib/notifications/outbox";
import { buildServiceAccountJwt, isPushConfigured, resetPushTokenCache, sendPush } from "@/lib/notifications/push";
import { log, redactForLog, scrubLogString, REDACTED } from "@/lib/logger";
import { dbSizeLimitBytes, shapeDbSize } from "@/lib/db-size";
import { sendMarketingEmail } from "@/lib/email";
import { GET as auditLogsGET } from "@/app/api/v1/admin/audit-logs/route";

beforeEach(() => {
  dbState.user = null;
  dbState.outboxRows = [];
  dbState.outboxUpdates = [];
  dbState.auditTotal = 0;
  dbState.auditItems = [];
  dbState.auditWhere = null;
  delete process.env.FCM_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.UNSUBSCRIBE_SECRET;
  delete process.env.JWT_SECRET;
  resetPushTokenCache();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("opt-out: marketing band, transactional barkarar (59)", () => {
  it("classifies promotional types as marketing, care types transactional", () => {
    expect(classifyNotificationType("OFFER")).toBe("marketing");
    expect(classifyNotificationType("PROMO_DIWALI")).toBe("marketing");
    expect(classifyNotificationType("ORDER_CONFIRMED")).toBe("transactional");
    expect(classifyNotificationType("REFILL_REMINDER")).toBe("transactional");
    expect(classifyNotificationType("MEDICINE_REQUEST_CREATED")).toBe("transactional");
  });

  it("opted-out user: marketing blocked, transactional (OTP/order) still delivers", () => {
    const optedOut = { marketingOptedOut: true };
    expect(shouldDeliver("marketing", optedOut)).toBe(false);
    expect(shouldDeliver("transactional", optedOut)).toBe(true);
    expect(shouldDeliver("marketing", { marketingOptedOut: false })).toBe(true);
  });

  it("marketing email to unknown/opted-out recipient refuses before any send", async () => {
    process.env.RESEND_API_KEY = "test-key";
    const fetchFn = vi.fn(async () => new Response("{}", { status: 200 }));
    dbState.user = null; // unknown address = may not market
    await expect(
      sendMarketingEmail(
        { to: "nobody@example.in", subject: "Offer", html: "<p>x</p>", text: "x" },
        {},
        fetchFn as any,
      ),
    ).rejects.toThrow("MARKETING_OPTED_OUT");
    expect(fetchFn).not.toHaveBeenCalled();
    delete process.env.RESEND_API_KEY;
  });

  it("unsubscribe token round-trips, tamper fails, no secret = no token", () => {
    expect(createUnsubscribeToken("user-1")).toBeNull();
    process.env.UNSUBSCRIBE_SECRET = "test-secret-at-least-16-chars";
    const token = createUnsubscribeToken("user-1");
    expect(token).toBeTruthy();
    expect(verifyUnsubscribeToken(token!)).toBe("user-1");
    expect(verifyUnsubscribeToken(token!.replace(/.$/, "x"))).toBeNull();
    expect(verifyUnsubscribeToken("garbage")).toBeNull();
    // Token for one user never verifies as another.
    const other = createUnsubscribeToken("user-2")!;
    expect(verifyUnsubscribeToken(other)).toBe("user-2");
  });
});

describe("retry policy + queue (60)", () => {
  it("backoff grows exponentially, caps, jitter bounded", () => {
    const noJitter = () => 0.5;
    expect(backoffMs(1, noJitter)).toBe(30_000);
    expect(backoffMs(2, noJitter)).toBe(60_000);
    expect(backoffMs(3, noJitter)).toBe(120_000);
    expect(backoffMs(30, noJitter)).toBe(RETRY_MAX_MS);
    expect(backoffMs(1, () => 0)).toBeGreaterThanOrEqual(24_000);
    expect(backoffMs(1, () => 1)).toBeLessThanOrEqual(36_000);
  });

  it("retryable: 5xx/429/network; not retryable: config/invalid/consent/4xx", () => {
    expect(isRetryableError(new Error("MSG91 rejected (HTTP 503)"))).toBe(true);
    expect(isRetryableError(new Error("HTTP 429"))).toBe(true);
    expect(isRetryableError(new Error("fetch failed"))).toBe(true);
    expect(isRetryableError(Object.assign(new Error("x"), { name: "MessagingNotConfigured" }))).toBe(false);
    expect(isRetryableError(new Error("Invalid Indian mobile number"))).toBe(false);
    expect(isRetryableError(new Error("MARKETING_OPTED_OUT"))).toBe(false);
    expect(isRetryableError(new Error("HTTP 400"))).toBe(false);
  });

  it("withRetry retries retryable failures, never non-retryable", async () => {
    let calls = 0;
    const ok = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new Error("HTTP 503");
        return "sent";
      },
      { sleep: async () => {}, random: () => 0.5 },
    );
    expect(ok).toBe("sent");
    expect(calls).toBe(3);

    let calls2 = 0;
    await expect(
      withRetry(
        async () => {
          calls2++;
          throw Object.assign(new Error("not configured"), { name: "EmailNotConfigured" });
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow("not configured");
    expect(calls2).toBe(1);
  });

  it("secret payloads are refused by the durable queue", () => {
    expect(payloadHasSecret({ template: "order_confirmed", vars: {} })).toBe(false);
    expect(payloadHasSecret({ otp: "123456" })).toBe(true);
    expect(payloadHasSecret({ resetToken: "abc" })).toBe(true);
  });

  it("processor: sent / retried with backoff / dead after max / marketing opt-out skipped", async () => {
    const base = {
      channel: "whatsapp",
      kind: "whatsapp_template",
      category: "transactional",
      userId: null,
      recipient: "9876543210",
      payload: "{}",
      maxAttempts: 5,
    };
    dbState.outboxRows = [
      { ...base, id: "r-sent", attempts: 1 },
      { ...base, id: "r-retry", attempts: 1 },
      { ...base, id: "r-dead", attempts: 4 },
      { ...base, id: "r-skip", attempts: 1, category: "marketing", userId: "user-9" },
    ];
    dbState.user = { marketingOptOutAt: new Date(), pushNotificationsEnabled: true };
    const dispatch = vi.fn(async (row: any) => {
      if (row.id === "r-retry" || row.id === "r-dead") throw new Error("HTTP 503");
    });
    const result = await processDueOutbox({ dispatch });
    expect(result).toEqual({ scanned: 4, sent: 1, retried: 1, dead: 1, skipped: 1 });
    const byId = Object.fromEntries(dbState.outboxUpdates.map((u) => [u.where.id, u.data]));
    expect(byId["r-sent"].status).toBe("SENT");
    expect(byId["r-retry"].nextAttemptAt).toBeInstanceOf(Date);
    expect(byId["r-dead"].status).toBe("DEAD");
    expect(byId["r-skip"].status).toBe("SKIPPED");
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ id: "r-skip" }));
  });
});

describe("FCM push-send (60)", () => {
  it("bina keys: honest disabled, fake sent kabhi nahi", async () => {
    expect(isPushConfigured()).toBe(false);
    const fetchFn = vi.fn();
    const result = await sendPush("device-token-123", { title: "t", body: "b" }, fetchFn as any);
    expect(result).toEqual({ status: "disabled", reason: "not_configured" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("keys ke saath: OAuth JWT signed + FCM v1 send", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const sa = { client_email: "svc@proj.iam.gserviceaccount.com", private_key: pem, project_id: "proj-1" };
    const jwt = buildServiceAccountJwt(sa, 1_700_000_000);
    const [h, c, sig] = jwt.split(".");
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${h}.${c}`);
    expect(verifier.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(c, "base64url").toString()).scope).toContain("firebase.messaging");

    process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify(sa);
    const fetchFn = vi.fn(async (url: string) => {
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ name: "projects/proj-1/messages/1" }), { status: 200 });
    });
    const result = await sendPush("device-token-123", { title: "Order", body: "Confirmed" }, fetchFn as any);
    expect(result).toEqual({ status: "sent", providerMessageId: "projects/proj-1/messages/1" });
    const fcmCall = fetchFn.mock.calls.find(([u]) => String(u).includes("fcm.googleapis.com"));
    expect(String(fcmCall![0])).toContain("/v1/projects/proj-1/messages:send");
  });

  it("dead token: failed + tokenInvalid, 5xx retryable", async () => {
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    process.env.FCM_SERVICE_ACCOUNT_JSON = JSON.stringify({
      client_email: "svc@proj.iam.gserviceaccount.com",
      private_key: pem,
      project_id: "proj-1",
    });
    const fetchFn = vi.fn(async (url: string) =>
      String(url).includes("oauth2")
        ? new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 })
        : new Response(JSON.stringify({ error: { status: "UNREGISTERED" } }), { status: 404 }),
    );
    const result = await sendPush("dead-token", { title: "t", body: "b" }, fetchFn as any);
    expect(result.status).toBe("failed");
    if (result.status === "failed") {
      expect(result.tokenInvalid).toBe(true);
      expect(result.retryable).toBe(false);
    }
  });
});

describe("logger redaction layer (50)", () => {
  it("masks secret keys recursively, keeps useful fields", () => {
    const out = redactForLog({
      msg: "login",
      userId: "u1",
      password: "hunter2",
      nested: { otp: "123456", apiKey: "k", orderId: "o1" },
      list: [{ token: "t" }, { status: "ok" }],
    }) as any;
    expect(out.userId).toBe("u1");
    expect(out.password).toBe(REDACTED);
    expect(out.nested.otp).toBe(REDACTED);
    expect(out.nested.apiKey).toBe(REDACTED);
    expect(out.nested.orderId).toBe("o1");
    expect(out.list[0].token).toBe(REDACTED);
    expect(out.list[1].status).toBe("ok");
  });

  it("scrubs Bearer/JWT/key=value/URL credentials in strings", () => {
    expect(scrubLogString("Authorization: Bearer abc.def.ghi")).not.toContain("abc.def");
    expect(scrubLogString("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart")).toContain(REDACTED);
    expect(scrubLogString("otp=483920 password: hunter2")).not.toContain("483920");
    expect(scrubLogString("postgres://user:s3cret@host/db")).not.toContain("s3cret");
    expect(scrubLogString("order ORD-123 confirmed")).toBe("order ORD-123 confirmed");
  });

  it("circular payloads and Errors never throw, err text scrubbed", () => {
    const circular: any = { msg: "x" };
    circular.self = circular;
    expect(() => log.info(circular)).not.toThrow();
    const out = redactForLog({ err: new Error("failed password=hunter2") }) as any;
    expect(out.err.message).not.toContain("hunter2");
  });
});

describe("DB size vs limit (57)", () => {
  it("limit unknown when env unset — honest null, never guessed", () => {
    expect(dbSizeLimitBytes({} as any)).toBeNull();
    expect(dbSizeLimitBytes({ DB_SIZE_LIMIT_MB: "512" } as any)).toBe(512 * 1024 * 1024);
    const report = shapeDbSize(100 * 1024 * 1024, [{ table: "User", sizeBytes: 1024 }], null);
    expect(report.status).toBe("ok");
    expect(report.sizeMb).toBe(100);
    expect(report.limitMb).toBeNull();
    expect(report.usedPct).toBeNull();
  });

  it("usedPct computed when limit known; query failure = unknown", () => {
    const report = shapeDbSize(256 * 1024 * 1024, [], 512 * 1024 * 1024);
    expect(report.usedPct).toBe(50);
    expect(shapeDbSize(null, [], null).status).toBe("unknown");
    expect(shapeDbSize(undefined, [], null).sizeBytes).toBeNull();
  });
});

describe("audit-log API pagination + user filter (49)", () => {
  it("page/pageSize/actorId/actorRole pass through, total is full count", async () => {
    dbState.auditTotal = 123;
    dbState.auditItems = [{ id: "a1" }];
    const req = {
      nextUrl: new URL("http://x/api/v1/admin/audit-logs?page=3&pageSize=10&actorId=user-7&actorRole=DOCTOR"),
    } as any;
    const res: any = await auditLogsGET(req);
    expect(res.data.total).toBe(123);
    expect(res.data.page).toBe(3);
    expect(res.data.pageSize).toBe(10);
    expect(res.data.totalPages).toBe(13);
    expect(dbState.auditWhere).toMatchObject({ actorId: "user-7", actorRole: "DOCTOR" });
  });

  it("pageSize clamped, bad dates rejected", async () => {
    const req = {
      nextUrl: new URL("http://x/api/v1/admin/audit-logs?pageSize=99999"),
    } as any;
    const res: any = await auditLogsGET(req);
    expect(res.data.pageSize).toBe(200);
    const bad = { nextUrl: new URL("http://x/api/v1/admin/audit-logs?from=not-a-date") } as any;
    const badRes: any = await auditLogsGET(bad);
    expect(badRes.status).toBe(400);
  });
});
