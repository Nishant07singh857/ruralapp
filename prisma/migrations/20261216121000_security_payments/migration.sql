-- Security fix (report §9.5): atomic refund idempotency claim.
-- PaymentTransaction.idempotencyKey holds refund:<paymentId>:<client key>
-- for the claim row created BEFORE any money moves; the unique index
-- makes concurrent same-key refunds collide instead of double-refunding.
ALTER TABLE "PaymentTransaction" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentTransaction_idempotencyKey_key"
  ON "PaymentTransaction"("idempotencyKey");
