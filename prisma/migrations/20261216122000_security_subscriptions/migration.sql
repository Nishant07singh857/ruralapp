-- Security: a Razorpay payment id may fund exactly one subscription
-- activation ever. consumedRazorpayPaymentId records the payment that
-- activated the current/last cycle; the unique index makes replay of the
-- same payment for a later cycle (or another subscription) fail atomically.
ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "consumedRazorpayPaymentId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Subscription_consumedRazorpayPaymentId_key"
  ON "Subscription" ("consumedRazorpayPaymentId");
