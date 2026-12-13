-- Admin-created IDs: temporary password must be replaced on first login.
-- Existing users default to false (no forced change for self-registered
-- or already-approved partner accounts).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
