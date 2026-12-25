-- Per-session logout denylist (audit C-H02, 2026-12-23).
-- Logout inserts "jti:<uuid>" (the presented access token) and
-- "sid:<refreshFamilyId>" (every access token of that device session)
-- rows; getSession rejects listed tokens so the 7-day JWT dies at
-- logout instead of at expiry. Rows expire with the token.
-- Apply BEFORE deploying code that reads this table: getSession fails
-- closed on DB errors, so code-first would deny every session.

CREATE TABLE "RevokedAccessToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RevokedAccessToken_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RevokedAccessToken_expiresAt_idx" ON "RevokedAccessToken"("expiresAt");
CREATE INDEX "RevokedAccessToken_userId_idx" ON "RevokedAccessToken"("userId");

ALTER TABLE "RevokedAccessToken"
    ADD CONSTRAINT "RevokedAccessToken_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
