import { describe, expect, it } from "vitest";
import {
  evaluateSubscription,
  mapRazorpaySubscriptionEvent,
} from "@/lib/subscription-lifecycle";

const periodEnd = new Date("2026-12-01T10:00:00Z");

describe("dunning / lifecycle transitions", () => {
  it("ACTIVE inside period: no action", () => {
    const d = evaluateSubscription(
      { status: "ACTIVE", expiresAt: periodEnd, autoRenew: true },
      new Date("2026-11-20T10:00:00Z"),
    );
    expect(d.action).toBe("NONE");
  });

  it("cancel-at-period-end -> CANCELLED at period end (not EXPIRED)", () => {
    const d = evaluateSubscription(
      { status: "ACTIVE", expiresAt: periodEnd, autoRenew: false, cancelAtPeriodEnd: true },
      new Date("2026-12-02T10:00:00Z"),
    );
    expect(d).toMatchObject({ action: "END_CANCELLED", nextStatus: "CANCELLED" });
  });

  it("auto-renew off (one-time checkout) -> EXPIRED at period end", () => {
    const d = evaluateSubscription(
      { status: "ACTIVE", expiresAt: periodEnd, autoRenew: false },
      new Date("2026-12-02T10:00:00Z"),
    );
    expect(d).toMatchObject({ action: "EXPIRE", nextStatus: "EXPIRED" });
  });

  it("auto-renew unpaid -> PAST_DUE with 7-day grace, then EXPIRED", () => {
    const grace = evaluateSubscription(
      { status: "ACTIVE", expiresAt: periodEnd, autoRenew: true },
      new Date("2026-12-03T10:00:00Z"),
    );
    expect(grace).toMatchObject({ action: "ENTER_PAST_DUE", nextStatus: "PAST_DUE" });
    expect(grace.graceEndsAt?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(grace.graceDaysLeft).toBe(5);

    const inGrace = evaluateSubscription(
      { status: "PAST_DUE", expiresAt: periodEnd, graceEndsAt: grace.graceEndsAt, dunningAttempts: 3 },
      new Date("2026-12-07T10:00:00Z"),
    );
    expect(inGrace.action).toBe("NONE");
    expect(inGrace.graceDaysLeft).toBe(1);

    const expired = evaluateSubscription(
      { status: "PAST_DUE", expiresAt: periodEnd },
      new Date("2026-12-09T10:00:00Z"),
    );
    expect(expired).toMatchObject({ action: "EXPIRE", nextStatus: "EXPIRED" });
  });

  it("dunning retries due at +1/+3/+5 days, once each", () => {
    const base = { status: "PAST_DUE", expiresAt: periodEnd };
    expect(evaluateSubscription({ ...base, dunningAttempts: 0 }, new Date("2026-12-02T11:00:00Z")).action)
      .toBe("DUNNING_RETRY");
    expect(evaluateSubscription({ ...base, dunningAttempts: 1 }, new Date("2026-12-02T11:00:00Z")).action)
      .toBe("NONE"); // +1 retry already sent, +3 not reached
    expect(evaluateSubscription({ ...base, dunningAttempts: 1 }, new Date("2026-12-04T11:00:00Z")).action)
      .toBe("DUNNING_RETRY");
    expect(evaluateSubscription({ ...base, dunningAttempts: 2 }, new Date("2026-12-06T11:00:00Z")).action)
      .toBe("DUNNING_RETRY");
  });

  it("awaiting first payment (no period) is left alone; terminal states untouched", () => {
    expect(evaluateSubscription({ status: "PAST_DUE", expiresAt: null }).action).toBe("NONE");
    expect(evaluateSubscription({ status: "EXPIRED", expiresAt: periodEnd }).action).toBe("NONE");
    expect(evaluateSubscription({ status: "PAUSED", expiresAt: periodEnd }).action).toBe("NONE");
    expect(evaluateSubscription({ status: "CANCELLED", expiresAt: periodEnd }).action).toBe("NONE");
  });
});

describe("Razorpay subscription webhook mapping", () => {
  const payload = (event: string, entity: any = {}) => ({
    event,
    payload: {
      subscription: {
        entity: {
          id: "sub_123",
          current_start: 1765000000,
          current_end: 1767592000,
          notes: { subscriptionId: "local_1", plan: "PATIENT_CARE" },
          ...entity,
        },
      },
      payment: { entity: { id: "pay_1", amount: 9900 } },
    },
  });

  it("charged/activated/authenticated/resumed -> ACTIVATE with period + binding", () => {
    for (const event of ["subscription.charged", "subscription.activated", "subscription.authenticated", "subscription.resumed"]) {
      const mapped = mapRazorpaySubscriptionEvent(payload(event));
      expect(mapped.action).toBe("ACTIVATE");
      expect(mapped.providerSubscriptionId).toBe("sub_123");
      expect(mapped.localSubscriptionId).toBe("local_1");
      expect(mapped.plan).toBe("PATIENT_CARE");
      expect(mapped.currentPeriodEnd?.getTime()).toBe(1767592000 * 1000);
    }
  });

  it("pending/halted -> PAST_DUE; cancelled/completed/paused map distinctly", () => {
    expect(mapRazorpaySubscriptionEvent(payload("subscription.pending")).action).toBe("PAST_DUE");
    expect(mapRazorpaySubscriptionEvent(payload("subscription.halted")).action).toBe("PAST_DUE");
    expect(mapRazorpaySubscriptionEvent(payload("subscription.cancelled")).action).toBe("CANCELLED");
    expect(mapRazorpaySubscriptionEvent(payload("subscription.completed")).action).toBe("EXPIRED");
    expect(mapRazorpaySubscriptionEvent(payload("subscription.paused")).action).toBe("PAUSED");
  });

  it("unknown / malformed payloads -> IGNORE, never throw", () => {
    expect(mapRazorpaySubscriptionEvent(payload("payment.captured")).action).toBe("IGNORE");
    expect(mapRazorpaySubscriptionEvent(null).action).toBe("IGNORE");
    expect(mapRazorpaySubscriptionEvent({}).providerSubscriptionId).toBeNull();
    expect(mapRazorpaySubscriptionEvent(payload("subscription.charged", { current_end: undefined })).currentPeriodEnd)
      .toBeNull();
  });
});
