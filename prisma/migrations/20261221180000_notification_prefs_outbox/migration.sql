-- Notification opt-out + durable retry outbox (21 Dec 2026, audit items 59/60).
-- User.marketingOptOutAt: marketing band, transactional (OTP/order/care) barkarar.
-- User.pushNotificationsEnabled: push channel switch, in-app inbox unaffected.
-- NotificationOutbox: failed SMS/WhatsApp/email/push replay queue; payload
-- kabhi OTP/reset-link nahi rakhta (src/lib/notifications/outbox.ts guard).

ALTER TABLE "User" ADD COLUMN "marketingOptOutAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "pushNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "NotificationOutbox" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'transactional',
    "userId" TEXT,
    "recipient" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "dedupeKey" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationOutbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "NotificationOutbox_channel_check" CHECK ("channel" IN ('sms', 'whatsapp', 'email', 'push')),
    CONSTRAINT "NotificationOutbox_category_check" CHECK ("category" IN ('transactional', 'marketing')),
    CONSTRAINT "NotificationOutbox_status_check" CHECK ("status" IN ('PENDING', 'SENT', 'DEAD', 'SKIPPED'))
);

CREATE UNIQUE INDEX "NotificationOutbox_dedupeKey_key" ON "NotificationOutbox"("dedupeKey");
CREATE INDEX "NotificationOutbox_status_nextAttemptAt_idx" ON "NotificationOutbox"("status", "nextAttemptAt");
CREATE INDEX "NotificationOutbox_channel_status_idx" ON "NotificationOutbox"("channel", "status");
CREATE INDEX "NotificationOutbox_createdAt_idx" ON "NotificationOutbox"("createdAt");
