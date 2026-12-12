import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";
import {
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from "@/lib/payments/razorpay";

// Contract (foundation):
//   verifyWebhookSignature(rawBody, signature, secret): boolean
//     HMAC-SHA256 hex of the raw body, timing-safe compare.
//   verifyCheckoutSignature({ orderId, paymentId, signature, secret })
//     HMAC-SHA256 hex of `${orderId}|${paymentId}`.
// Test secrets only — no network, no real keys.

const SECRET = "test_webhook_secret_not_real";
const hmac = (data: string, secret = SECRET) =>
  createHmac("sha256", secret).update(data).digest("hex");

describe("verifyWebhookSignature", () => {
  const body = JSON.stringify({ event: "payment.captured", payload: { id: "pay_test123" } });

  it("accepts a correct signature", () => {
    expect(verifyWebhookSignature(body, hmac(body), SECRET)).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifyWebhookSignature(body + " ", hmac(body), SECRET)).toBe(false);
  });

  it("rejects a wrong secret", () => {
    expect(verifyWebhookSignature(body, hmac(body, "other_secret"), SECRET)).toBe(false);
  });

  it("rejects empty/garbage signatures without throwing", () => {
    expect(verifyWebhookSignature(body, "", SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, "not-hex", SECRET)).toBe(false);
    expect(verifyWebhookSignature(body, "abcd", SECRET)).toBe(false);
  });
});

describe("verifyCheckoutSignature", () => {
  const orderId = "order_test123";
  const paymentId = "pay_test456";
  const good = hmac(`${orderId}|${paymentId}`);

  it("accepts a correct signature", () => {
    expect(
      verifyCheckoutSignature({ orderId, paymentId, signature: good, secret: SECRET }),
    ).toBe(true);
  });

  it("rejects swapped ids", () => {
    expect(
      verifyCheckoutSignature({ orderId: paymentId, paymentId: orderId, signature: good, secret: SECRET }),
    ).toBe(false);
  });

  it("rejects a wrong secret and garbage signature", () => {
    expect(
      verifyCheckoutSignature({ orderId, paymentId, signature: good, secret: "nope" }),
    ).toBe(false);
    expect(
      verifyCheckoutSignature({ orderId, paymentId, signature: "", secret: SECRET }),
    ).toBe(false);
  });
});
