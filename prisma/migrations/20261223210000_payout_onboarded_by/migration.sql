-- Maker-checker for money destinations: record WHO onboarded/replaced
-- each partner's RazorpayX payout account. Settlement approve blocks
-- the same admin from approving a payout to a destination they pointed
-- within the cooling-off window (PAYOUT_ONBOARDING_COOLING_OFF_HOURS,
-- default 24). Additive nullable columns only; existing rows keep NULL
-- (no maker recorded — approve is not blocked for them).
ALTER TABLE "Doctor" ADD COLUMN "payoutOnboardedBy" TEXT;
ALTER TABLE "Lab" ADD COLUMN "payoutOnboardedBy" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "payoutOnboardedBy" TEXT;
