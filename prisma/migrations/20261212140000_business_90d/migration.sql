-- Business-90d (integrator): settlement/payouts/invoices (A), care plans +
-- subscription lifecycle (B), delivery ops + verified reviews (C), DPDP
-- rights + AI usage/review (D), lab NABL/report columns + status history (E).
-- ADDITIVE except the documented Review dedupe/legacy-hide below.
-- Hand-written to match prisma/schema.prisma (prisma migrate dev unavailable
-- in the build env: engine download ECONNRESET). Verify with
-- `prisma migrate diff` + apply on a throwaway Postgres before production
-- (docs/DATABASE.md). Money = BIGINT paise. DO NOT run against a real DB
-- until that drill passes.
--
-- Legacy-data notes:
-- * Review: duplicate (userId, orderId/appointmentId/labOrderId, targetType)
--   rows are deleted keeping the earliest (createdAt, then id) so the new
--   unique indexes can be created. Postgres treats NULLs as distinct, so
--   each unique only binds its own transaction kind (intended).
-- * Review: pre-existing rows are unverified (verified=false) and are set
--   moderationStatus='HIDDEN' + hidden=true so public ratings become
--   verified-only (partition C recommendation). To keep legacy reviews
--   public instead, comment out that UPDATE before applying and recompute
--   ratings afterwards.
-- * Pharmacy/Doctor/Lab rating+ratingCount are recomputed below from
--   APPROVED verified reviews (bayesian prior mean 3.8, weight 10; 0 when
--   none) — same formula as src/lib/reviews.ts.
-- * LabOrder.reportUrl: 'private://lab-reports/<key>' rows are backfilled
--   into reportStorageKey. Legacy http(s) reportUrl rows are left NULL
--   (possible public PHI links; lab must re-upload, download fails closed).
--   Drop reportUrl in a later migration after code reads reportStorageKey.
-- * Delivery.otp plaintext: otpHash cannot be backfilled in SQL (bcrypt).
--   Run an app-side backfill (hashOtp per in-flight row) and rework the
--   patient reveal before dropping otp; code prefers otpHash and falls
--   back to constant-time plaintext compare meanwhile.
-- * Delivery ledger backfill: replay recordDeliveryLedger for deliveries
--   completed while schema was pending (AuditLog DELIVERY_LEDGER_DEFERRED).

-- Pharmacy: ratingCount + tax / RazorpayX onboarding ids (A + C)
ALTER TABLE "Pharmacy" ADD COLUMN "ratingCount" INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE "Pharmacy" ADD COLUMN "gstin" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "pan" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "razorpayxContactId" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "razorpayxFundAccountId" TEXT;

-- Doctor / Lab: ratingCount (C); Lab: NABL accreditation (E)
ALTER TABLE "Doctor" ADD COLUMN "ratingCount" INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE "Lab" ADD COLUMN "ratingCount" INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE "Lab" ADD COLUMN "nablNumber" TEXT;
ALTER TABLE "Lab" ADD COLUMN "nablValidUntil" TIMESTAMP(3);
ALTER TABLE "Lab" ADD COLUMN "nablVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Lab" ADD COLUMN "nablVerifiedBy" TEXT;
CREATE INDEX "Lab_nablValidUntil_idx" ON "Lab"("nablValidUntil");

-- Subscription: recurring provider + dunning lifecycle (B)
ALTER TABLE "Subscription" ADD COLUMN "provider" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "providerSubscriptionId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "providerPlanId" TEXT;
ALTER TABLE "Subscription" ADD COLUMN "cancelAtPeriodEnd" BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE "Subscription" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "graceEndsAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "lastPaymentAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "dunningAttempts" INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE "Subscription" ADD COLUMN "lastDunningAt" TIMESTAMP(3);
ALTER TABLE "Subscription" ADD COLUMN "nextRetryAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Subscription_providerSubscriptionId_key" ON "Subscription"("providerSubscriptionId");
CREATE INDEX "Subscription_userId_status_idx" ON "Subscription"("userId", "status");
CREATE INDEX "Subscription_status_expiresAt_idx" ON "Subscription"("status", "expiresAt");

-- Delivery: lifecycle stamps, hashed OTP, proof photo (C)
ALTER TABLE "Delivery" ADD COLUMN "assignedAt" TIMESTAMP(3);
ALTER TABLE "Delivery" ADD COLUMN "acceptedAt" TIMESTAMP(3);
ALTER TABLE "Delivery" ADD COLUMN "pickedUpAt" TIMESTAMP(3);
ALTER TABLE "Delivery" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "Delivery" ADD COLUMN "distanceKm" DOUBLE PRECISION;
ALTER TABLE "Delivery" ADD COLUMN "otpHash" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "otpAttempts" INTEGER DEFAULT 0 NOT NULL;
ALTER TABLE "Delivery" ADD COLUMN "otpVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Delivery" ADD COLUMN "proofPhotoPath" TEXT;
ALTER TABLE "Delivery" ADD COLUMN "proofPhotoBucket" TEXT;

-- LabOrder: private report storage + lifecycle stamps (E)
ALTER TABLE "LabOrder" ADD COLUMN "reportStorageKey" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "reportBucket" TEXT DEFAULT 'lab-reports';
ALTER TABLE "LabOrder" ADD COLUMN "reportContentType" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "reportSizeBytes" INTEGER;
ALTER TABLE "LabOrder" ADD COLUMN "reportUploadedAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "reportUploadedBy" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "sampleCollectedAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "sampleCollectorName" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "sampleCollectorPhone" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "processingStartedAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "reportReadyAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "deliveredAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "LabOrder" ADD COLUMN "cancelReason" TEXT;
ALTER TABLE "LabOrder" ADD COLUMN "cancelledBy" TEXT;
CREATE INDEX "LabOrder_labId_status_idx" ON "LabOrder"("labId", "status");
CREATE INDEX "LabOrder_patientId_status_idx" ON "LabOrder"("patientId", "status");
UPDATE "LabOrder" SET "reportStorageKey" = substring("reportUrl" from length('private://lab-reports/') + 1)
  WHERE "reportUrl" LIKE 'private://lab-reports/%';

-- Review: verified/moderation columns (C). updatedAt gets a DB default so
-- existing rows are valid; Prisma @updatedAt maintains it thereafter.
ALTER TABLE "Review" ADD COLUMN "appointmentId" TEXT;
ALTER TABLE "Review" ADD COLUMN "labOrderId" TEXT;
ALTER TABLE "Review" ADD COLUMN "verified" BOOLEAN DEFAULT false NOT NULL;
ALTER TABLE "Review" ADD COLUMN "moderationStatus" TEXT DEFAULT 'APPROVED' NOT NULL;
ALTER TABLE "Review" ADD COLUMN "flags" TEXT;
ALTER TABLE "Review" ADD COLUMN "moderatedBy" TEXT;
ALTER TABLE "Review" ADD COLUMN "moderatedAt" TIMESTAMP(3);
ALTER TABLE "Review" ADD COLUMN "updatedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL;

-- Review dedupe (keep earliest) so the unique indexes below can be created.
DELETE FROM "Review" r USING "Review" keep
  WHERE r."orderId" IS NOT NULL AND r."userId" = keep."userId"
    AND r."orderId" = keep."orderId" AND r."targetType" = keep."targetType"
    AND (keep."createdAt", keep."id") < (r."createdAt", r."id");
DELETE FROM "Review" r USING "Review" keep
  WHERE r."appointmentId" IS NOT NULL AND r."userId" = keep."userId"
    AND r."appointmentId" = keep."appointmentId" AND r."targetType" = keep."targetType"
    AND (keep."createdAt", keep."id") < (r."createdAt", r."id");
DELETE FROM "Review" r USING "Review" keep
  WHERE r."labOrderId" IS NOT NULL AND r."userId" = keep."userId"
    AND r."labOrderId" = keep."labOrderId" AND r."targetType" = keep."targetType"
    AND (keep."createdAt", keep."id") < (r."createdAt", r."id");

-- Legacy unverified reviews stop being public (see header note).
UPDATE "Review" SET "moderationStatus" = 'HIDDEN', "hidden" = true WHERE "verified" = false;

CREATE UNIQUE INDEX "Review_userId_orderId_targetType_key" ON "Review"("userId", "orderId", "targetType");
CREATE UNIQUE INDEX "Review_userId_appointmentId_targetType_key" ON "Review"("userId", "appointmentId", "targetType");
CREATE UNIQUE INDEX "Review_userId_labOrderId_targetType_key" ON "Review"("userId", "labOrderId", "targetType");
CREATE INDEX "Review_targetType_targetId_moderationStatus_idx" ON "Review"("targetType", "targetId", "moderationStatus");
CREATE INDEX "Review_moderationStatus_idx" ON "Review"("moderationStatus");

-- Rating recompute from APPROVED verified reviews (bayesian 3.8 / 10).
UPDATE "Pharmacy" t SET "ratingCount" = sub.c,
  "rating" = CASE WHEN sub.c = 0 THEN 0 ELSE (38.0 + sub.s) / (10 + sub.c) END
  FROM (SELECT p."id", COUNT(r."id") AS c, COALESCE(SUM(r."rating"), 0) AS s
        FROM "Pharmacy" p LEFT JOIN "Review" r
          ON r."targetType" = 'PHARMACY' AND r."targetId" = p."id"
         AND r."verified" = true AND r."moderationStatus" = 'APPROVED'
        GROUP BY p."id") sub WHERE t."id" = sub."id";
UPDATE "Doctor" t SET "ratingCount" = sub.c,
  "rating" = CASE WHEN sub.c = 0 THEN 0 ELSE (38.0 + sub.s) / (10 + sub.c) END
  FROM (SELECT p."id", COUNT(r."id") AS c, COALESCE(SUM(r."rating"), 0) AS s
        FROM "Doctor" p LEFT JOIN "Review" r
          ON r."targetType" = 'DOCTOR' AND r."targetId" = p."id"
         AND r."verified" = true AND r."moderationStatus" = 'APPROVED'
        GROUP BY p."id") sub WHERE t."id" = sub."id";
UPDATE "Lab" t SET "ratingCount" = sub.c,
  "rating" = CASE WHEN sub.c = 0 THEN 0 ELSE (38.0 + sub.s) / (10 + sub.c) END
  FROM (SELECT p."id", COUNT(r."id") AS c, COALESCE(SUM(r."rating"), 0) AS s
        FROM "Lab" p LEFT JOIN "Review" r
          ON r."targetType" = 'LAB' AND r."targetId" = p."id"
         AND r."verified" = true AND r."moderationStatus" = 'APPROVED'
        GROUP BY p."id") sub WHERE t."id" = sub."id";

CREATE TABLE "CommissionRule" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "pharmacyId" TEXT,
    "category" TEXT,
    "rateBps" INTEGER NOT NULL,
    "active" BOOLEAN DEFAULT true NOT NULL,
    "effectiveFrom" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CommissionRule_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CommissionRule_scope_active_idx" ON "CommissionRule"("scope", "active");
CREATE INDEX "CommissionRule_pharmacyId_active_idx" ON "CommissionRule"("pharmacyId", "active");
CREATE INDEX "CommissionRule_category_active_idx" ON "CommissionRule"("category", "active");
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Settlement" (
    "id" TEXT NOT NULL,
    "pharmacyId" TEXT NOT NULL,
    "cycleKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "status" TEXT DEFAULT 'DRAFT' NOT NULL,
    "orderCount" INTEGER DEFAULT 0 NOT NULL,
    "grossPaise" BIGINT DEFAULT 0 NOT NULL,
    "deliveryFeePaise" BIGINT DEFAULT 0 NOT NULL,
    "refundPaise" BIGINT DEFAULT 0 NOT NULL,
    "commissionPaise" BIGINT DEFAULT 0 NOT NULL,
    "gstOnCommissionPaise" BIGINT DEFAULT 0 NOT NULL,
    "tdsPaise" BIGINT DEFAULT 0 NOT NULL,
    "netPayablePaise" BIGINT DEFAULT 0 NOT NULL,
    "currency" TEXT DEFAULT 'INR' NOT NULL,
    "generatedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Settlement_pharmacyId_cycleKey_key" ON "Settlement"("pharmacyId", "cycleKey");
CREATE INDEX "Settlement_pharmacyId_periodStart_idx" ON "Settlement"("pharmacyId", "periodStart");
CREATE INDEX "Settlement_status_idx" ON "Settlement"("status");
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "SettlementLine" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "grossPaise" BIGINT NOT NULL,
    "deliveryFeePaise" BIGINT DEFAULT 0 NOT NULL,
    "refundPaise" BIGINT DEFAULT 0 NOT NULL,
    "commissionPaise" BIGINT NOT NULL,
    "effectiveRateBps" INTEGER DEFAULT 0 NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "SettlementLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SettlementLine_orderId_key" ON "SettlementLine"("orderId");
CREATE INDEX "SettlementLine_settlementId_idx" ON "SettlementLine"("settlementId");
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "pharmacyId" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "status" TEXT DEFAULT 'PENDING' NOT NULL,
    "method" TEXT DEFAULT 'RAZORPAYX' NOT NULL,
    "providerRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "failureReason" TEXT,
    "initiatedBy" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Payout_settlementId_key" ON "Payout"("settlementId");
CREATE UNIQUE INDEX "Payout_idempotencyKey_key" ON "Payout"("idempotencyKey");
CREATE INDEX "Payout_pharmacyId_createdAt_idx" ON "Payout"("pharmacyId", "createdAt");
CREATE INDEX "Payout_status_idx" ON "Payout"("status");
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PayoutLedgerEntry" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT,
    "payoutId" TEXT,
    "pharmacyId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "PayoutLedgerEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PayoutLedgerEntry_settlementId_idx" ON "PayoutLedgerEntry"("settlementId");
CREATE INDEX "PayoutLedgerEntry_payoutId_idx" ON "PayoutLedgerEntry"("payoutId");
CREATE INDEX "PayoutLedgerEntry_pharmacyId_createdAt_idx" ON "PayoutLedgerEntry"("pharmacyId", "createdAt");
CREATE INDEX "PayoutLedgerEntry_account_idx" ON "PayoutLedgerEntry"("account");
ALTER TABLE "PayoutLedgerEntry" ADD CONSTRAINT "PayoutLedgerEntry_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayoutLedgerEntry" ADD CONSTRAINT "PayoutLedgerEntry_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "Payout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PayoutLedgerEntry" ADD CONSTRAINT "PayoutLedgerEntry_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "invoiceNumber" TEXT NOT NULL,
    "settlementId" TEXT,
    "pharmacyId" TEXT NOT NULL,
    "type" TEXT DEFAULT 'COMMISSION' NOT NULL,
    "status" TEXT DEFAULT 'ISSUED' NOT NULL,
    "issuedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "subtotalPaise" BIGINT NOT NULL,
    "cgstPaise" BIGINT DEFAULT 0 NOT NULL,
    "sgstPaise" BIGINT DEFAULT 0 NOT NULL,
    "igstPaise" BIGINT DEFAULT 0 NOT NULL,
    "totalPaise" BIGINT NOT NULL,
    "lineItemsJson" TEXT NOT NULL,
    "pharmacyGstin" TEXT,
    "platformGstin" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");
CREATE UNIQUE INDEX "Invoice_settlementId_key" ON "Invoice"("settlementId");
CREATE INDEX "Invoice_pharmacyId_issuedAt_idx" ON "Invoice"("pharmacyId", "issuedAt");
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CarePlan" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "conditions" TEXT DEFAULT '[]' NOT NULL,
    "status" TEXT DEFAULT 'ACTIVE' NOT NULL,
    "notes" TEXT,
    "reviewAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CarePlan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarePlan_patientId_status_idx" ON "CarePlan"("patientId", "status");
ALTER TABLE "CarePlan" ADD CONSTRAINT "CarePlan_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CarePlanItem" (
    "id" TEXT NOT NULL,
    "carePlanId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "medicineName" TEXT,
    "labTestName" TEXT,
    "doctorName" TEXT,
    "intervalDays" INTEGER DEFAULT 30 NOT NULL,
    "startAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "endAt" TIMESTAMP(3),
    "nextDueAt" TIMESTAMP(3),
    "lastDoneAt" TIMESTAMP(3),
    "reminderLeadDays" INTEGER DEFAULT 3 NOT NULL,
    "status" TEXT DEFAULT 'ACTIVE' NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CarePlanItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarePlanItem_carePlanId_status_idx" ON "CarePlanItem"("carePlanId", "status");
CREATE INDEX "CarePlanItem_status_nextDueAt_idx" ON "CarePlanItem"("status", "nextDueAt");
ALTER TABLE "CarePlanItem" ADD CONSTRAINT "CarePlanItem_carePlanId_fkey" FOREIGN KEY ("carePlanId") REFERENCES "CarePlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CarePlanItemCompletion" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "CarePlanItemCompletion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CarePlanItemCompletion_itemId_dueAt_idx" ON "CarePlanItemCompletion"("itemId", "dueAt");
ALTER TABLE "CarePlanItemCompletion" ADD CONSTRAINT "CarePlanItemCompletion_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CarePlanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DeliveryPartnerProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "available" BOOLEAN DEFAULT false NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "locationUpdatedAt" TIMESTAMP(3),
    "maxActiveDeliveries" INTEGER DEFAULT 3 NOT NULL,
    "serviceRadiusKm" INTEGER DEFAULT 15 NOT NULL,
    "vehicleType" TEXT,
    "rating" DOUBLE PRECISION DEFAULT 0 NOT NULL,
    "ratingCount" INTEGER DEFAULT 0 NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryPartnerProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryPartnerProfile_userId_key" ON "DeliveryPartnerProfile"("userId");
CREATE INDEX "DeliveryPartnerProfile_available_idx" ON "DeliveryPartnerProfile"("available");
ALTER TABLE "DeliveryPartnerProfile" ADD CONSTRAINT "DeliveryPartnerProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DeliveryPayout" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "baseFeePaise" BIGINT NOT NULL,
    "distanceFeePaise" BIGINT NOT NULL,
    "codHandlingPaise" BIGINT DEFAULT 0 NOT NULL,
    "totalPaise" BIGINT NOT NULL,
    "distanceKm" DOUBLE PRECISION,
    "status" TEXT DEFAULT 'PENDING' NOT NULL,
    "periodKey" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DeliveryPayout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeliveryPayout_deliveryId_key" ON "DeliveryPayout"("deliveryId");
CREATE INDEX "DeliveryPayout_partnerId_status_idx" ON "DeliveryPayout"("partnerId", "status");
CREATE INDEX "DeliveryPayout_periodKey_idx" ON "DeliveryPayout"("periodKey");
ALTER TABLE "DeliveryPayout" ADD CONSTRAINT "DeliveryPayout_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "CodReconciliation" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "expectedPaise" BIGINT NOT NULL,
    "collectedPaise" BIGINT NOT NULL,
    "depositedPaise" BIGINT DEFAULT 0 NOT NULL,
    "status" TEXT DEFAULT 'OPEN' NOT NULL,
    "depositedAt" TIMESTAMP(3),
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CodReconciliation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CodReconciliation_deliveryId_key" ON "CodReconciliation"("deliveryId");
CREATE INDEX "CodReconciliation_partnerId_status_idx" ON "CodReconciliation"("partnerId", "status");
ALTER TABLE "CodReconciliation" ADD CONSTRAINT "CodReconciliation_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DataRightsRequest" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT DEFAULT 'PENDING' NOT NULL,
    "reason" TEXT,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "resultSummary" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DataRightsRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DataRightsRequest_status_createdAt_idx" ON "DataRightsRequest"("status", "createdAt");
CREATE INDEX "DataRightsRequest_patientId_type_status_idx" ON "DataRightsRequest"("patientId", "type", "status");

CREATE TABLE "Grievance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patientId" TEXT,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT DEFAULT 'OPEN' NOT NULL,
    "acknowledgeBy" TIMESTAMP(3) NOT NULL,
    "resolveBy" TIMESTAMP(3) NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "handledBy" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Grievance_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Grievance_status_resolveBy_idx" ON "Grievance"("status", "resolveBy");
CREATE INDEX "Grievance_userId_createdAt_idx" ON "Grievance"("userId", "createdAt");

CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "requestCount" INTEGER DEFAULT 0 NOT NULL,
    "estimatedCostPaise" INTEGER DEFAULT 0 NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AiUsage_userId_day_feature_key" ON "AiUsage"("userId", "day", "feature");
CREATE INDEX "AiUsage_day_idx" ON "AiUsage"("day");

CREATE TABLE "AiReviewItem" (
    "id" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "patientId" TEXT,
    "confidence" DOUBLE PRECISION NOT NULL,
    "summary" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "status" TEXT DEFAULT 'PENDING' NOT NULL,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "AiReviewItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiReviewItem_status_createdAt_idx" ON "AiReviewItem"("status", "createdAt");

CREATE TABLE "LabOrderStatusHistory" (
    "id" TEXT NOT NULL,
    "labOrderId" TEXT NOT NULL,
    "fromStatus" TEXT,
    "toStatus" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "LabOrderStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LabOrderStatusHistory_labOrderId_createdAt_idx" ON "LabOrderStatusHistory"("labOrderId", "createdAt");
ALTER TABLE "LabOrderStatusHistory" ADD CONSTRAINT "LabOrderStatusHistory_labOrderId_fkey" FOREIGN KEY ("labOrderId") REFERENCES "LabOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-added CHECK constraints (status vocabularies + money invariants),
-- same style as 0001_baseline. Prisma does not model these; preserve them.
ALTER TABLE "CommissionRule" ADD CONSTRAINT "CommissionRule_scope_check" CHECK ("scope" IN ('DEFAULT','CATEGORY','PHARMACY') AND "rateBps" BETWEEN 0 AND 10000 AND ("scope" <> 'PHARMACY' OR "pharmacyId" IS NOT NULL) AND ("scope" <> 'CATEGORY' OR "category" IS NOT NULL));
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_status_check" CHECK ("status" IN ('DRAFT','APPROVED','PAID','FAILED','CANCELLED') AND "orderCount" >= 0 AND "grossPaise" >= 0 AND "deliveryFeePaise" >= 0 AND "refundPaise" >= 0 AND "commissionPaise" >= 0 AND "gstOnCommissionPaise" >= 0 AND "tdsPaise" >= 0 AND "periodEnd" > "periodStart");
ALTER TABLE "SettlementLine" ADD CONSTRAINT "SettlementLine_amounts_check" CHECK ("grossPaise" >= 0 AND "deliveryFeePaise" >= 0 AND "refundPaise" >= 0 AND "commissionPaise" >= 0 AND "effectiveRateBps" BETWEEN 0 AND 10000);
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_status_check" CHECK ("status" IN ('PENDING','PROCESSING','PAID','FAILED','REVERSED') AND "method" IN ('RAZORPAYX','MANUAL_BANK') AND "amountPaise" > 0);
ALTER TABLE "PayoutLedgerEntry" ADD CONSTRAINT "PayoutLedgerEntry_account_check" CHECK ("account" IN ('ORDER_REVENUE_CLEARING','PHARMACY_PAYABLE','PLATFORM_COMMISSION','GST_PAYABLE','TDS_PAYABLE','REFUND_CLEARING','PAYOUT_CLEARING') AND "direction" IN ('DEBIT','CREDIT') AND "amountPaise" > 0);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_status_check" CHECK ("status" IN ('ISSUED','VOID') AND "type" IN ('COMMISSION') AND "subtotalPaise" >= 0 AND "cgstPaise" >= 0 AND "sgstPaise" >= 0 AND "igstPaise" >= 0 AND "totalPaise" >= 0);
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_status_check" CHECK ("status" IN ('ACTIVE','PAST_DUE','CANCELLED','EXPIRED','PAUSED') AND "plan" IN ('PATIENT_CARE','PHARMACY_PRO','DOCTOR_PRO') AND "dunningAttempts" >= 0);
ALTER TABLE "CarePlan" ADD CONSTRAINT "CarePlan_status_check" CHECK ("status" IN ('ACTIVE','PAUSED','COMPLETED','ARCHIVED'));
ALTER TABLE "CarePlanItem" ADD CONSTRAINT "CarePlanItem_type_check" CHECK ("type" IN ('REFILL','LAB','CONSULT','MEDICATION','OTHER') AND "status" IN ('ACTIVE','PAUSED','COMPLETED') AND "intervalDays" BETWEEN 1 AND 365 AND "reminderLeadDays" >= 0);
ALTER TABLE "CarePlanItemCompletion" ADD CONSTRAINT "CarePlanItemCompletion_status_check" CHECK ("status" IN ('DONE','MISSED','SKIPPED'));
ALTER TABLE "DeliveryPartnerProfile" ADD CONSTRAINT "DeliveryPartnerProfile_limits_check" CHECK ("maxActiveDeliveries" >= 1 AND "serviceRadiusKm" > 0 AND "ratingCount" >= 0 AND ("vehicleType" IS NULL OR "vehicleType" IN ('BIKE','SCOOTER','BICYCLE','ON_FOOT')));
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_otpAttempts_check" CHECK ("otpAttempts" >= 0 AND ("distanceKm" IS NULL OR "distanceKm" >= 0));
ALTER TABLE "DeliveryPayout" ADD CONSTRAINT "DeliveryPayout_status_check" CHECK ("status" IN ('PENDING','APPROVED','PAID','VOID') AND "baseFeePaise" >= 0 AND "distanceFeePaise" >= 0 AND "codHandlingPaise" >= 0 AND "totalPaise" >= 0);
ALTER TABLE "CodReconciliation" ADD CONSTRAINT "CodReconciliation_status_check" CHECK ("status" IN ('OPEN','PARTIALLY_DEPOSITED','DEPOSITED','SETTLED','MISMATCH') AND "expectedPaise" >= 0 AND "collectedPaise" >= 0 AND "depositedPaise" >= 0);
ALTER TABLE "Review" ADD CONSTRAINT "Review_moderationStatus_check" CHECK ("moderationStatus" IN ('APPROVED','PENDING_REVIEW','HIDDEN','REJECTED'));
ALTER TABLE "Pharmacy" ADD CONSTRAINT "Pharmacy_ratingCount_check" CHECK ("ratingCount" >= 0);
ALTER TABLE "Doctor" ADD CONSTRAINT "Doctor_ratingCount_check" CHECK ("ratingCount" >= 0);
ALTER TABLE "Lab" ADD CONSTRAINT "Lab_ratingCount_check" CHECK ("ratingCount" >= 0);
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_reportSizeBytes_check" CHECK ("reportSizeBytes" IS NULL OR "reportSizeBytes" >= 0);
ALTER TABLE "DataRightsRequest" ADD CONSTRAINT "DataRightsRequest_status_check" CHECK ("status" IN ('PENDING','UNDER_REVIEW','APPROVED','REJECTED','COMPLETED') AND "type" IN ('ERASURE','ACCESS','CORRECTION'));
ALTER TABLE "Grievance" ADD CONSTRAINT "Grievance_status_check" CHECK ("status" IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLVED','CLOSED') AND "category" IN ('PRIVACY','CONSENT','DATA_ACCESS','ERASURE','SERVICE','OTHER'));
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_counts_check" CHECK ("requestCount" >= 0 AND "estimatedCostPaise" >= 0);
ALTER TABLE "AiReviewItem" ADD CONSTRAINT "AiReviewItem_status_check" CHECK ("status" IN ('PENDING','ACCEPTED','CORRECTED','DISMISSED') AND "confidence" BETWEEN 0 AND 1);
