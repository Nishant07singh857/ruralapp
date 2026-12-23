-- P1 (audit D-20/C-H05): doctor/lab partner settlement + RazorpayX
-- fund-account onboarding state. Additive only: new nullable columns,
-- new tables. Bank details are NEVER stored here — only RazorpayX ids
-- and a masked account label. Apply before deploying code that reads
-- these tables (settlement generation fails closed on DB errors).

-- Doctor payout onboarding
ALTER TABLE "Doctor" ADD COLUMN "gstin" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "razorpayxContactId" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "razorpayxFundAccountId" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "payoutAccountType" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "payoutAccountMasked" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "payoutIfsc" TEXT;
ALTER TABLE "Doctor" ADD COLUMN "payoutOnboardingStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE "Doctor" ADD COLUMN "payoutOnboardedAt" TIMESTAMP(3);

-- Lab payout onboarding
ALTER TABLE "Lab" ADD COLUMN "gstin" TEXT;
ALTER TABLE "Lab" ADD COLUMN "razorpayxContactId" TEXT;
ALTER TABLE "Lab" ADD COLUMN "razorpayxFundAccountId" TEXT;
ALTER TABLE "Lab" ADD COLUMN "payoutAccountType" TEXT;
ALTER TABLE "Lab" ADD COLUMN "payoutAccountMasked" TEXT;
ALTER TABLE "Lab" ADD COLUMN "payoutIfsc" TEXT;
ALTER TABLE "Lab" ADD COLUMN "payoutOnboardingStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE "Lab" ADD COLUMN "payoutOnboardedAt" TIMESTAMP(3);

-- Pharmacy onboarding state (contact/fund ids already existed)
ALTER TABLE "Pharmacy" ADD COLUMN "payoutAccountType" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "payoutAccountMasked" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "payoutIfsc" TEXT;
ALTER TABLE "Pharmacy" ADD COLUMN "payoutOnboardingStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED';
ALTER TABLE "Pharmacy" ADD COLUMN "payoutOnboardedAt" TIMESTAMP(3);

-- Backfill: pharmacies already carrying a fund account are onboarded.
UPDATE "Pharmacy"
SET "payoutOnboardingStatus" = 'ONBOARDED'
WHERE "razorpayxFundAccountId" IS NOT NULL;

-- Commission rules for doctors/labs
ALTER TABLE "CommissionRule" ADD COLUMN "doctorId" TEXT;
ALTER TABLE "CommissionRule" ADD COLUMN "labId" TEXT;
CREATE INDEX "CommissionRule_doctorId_active_idx" ON "CommissionRule"("doctorId", "active");
CREATE INDEX "CommissionRule_labId_active_idx" ON "CommissionRule"("labId", "active");
ALTER TABLE "CommissionRule"
    ADD CONSTRAINT "CommissionRule_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CommissionRule"
    ADD CONSTRAINT "CommissionRule_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Partner settlement (doctor/lab), mirroring pharmacy Settlement
CREATE TABLE "PartnerSettlement" (
    "id" TEXT NOT NULL,
    "partnerType" TEXT NOT NULL,
    "doctorId" TEXT,
    "labId" TEXT,
    "cycleKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "grossPaise" BIGINT NOT NULL DEFAULT 0,
    "refundPaise" BIGINT NOT NULL DEFAULT 0,
    "commissionPaise" BIGINT NOT NULL DEFAULT 0,
    "gstOnCommissionPaise" BIGINT NOT NULL DEFAULT 0,
    "tdsPaise" BIGINT NOT NULL DEFAULT 0,
    "netPayablePaise" BIGINT NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "generatedBy" TEXT,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PartnerSettlement_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PartnerSettlement_partner_check" CHECK (
        ("partnerType" = 'DOCTOR' AND "doctorId" IS NOT NULL AND "labId" IS NULL)
        OR ("partnerType" = 'LAB' AND "labId" IS NOT NULL AND "doctorId" IS NULL)
    )
);
CREATE INDEX "PartnerSettlement_partnerType_periodStart_idx" ON "PartnerSettlement"("partnerType", "periodStart");
CREATE INDEX "PartnerSettlement_status_idx" ON "PartnerSettlement"("status");
CREATE UNIQUE INDEX "PartnerSettlement_partnerType_doctorId_cycleKey_key" ON "PartnerSettlement"("partnerType", "doctorId", "cycleKey");
CREATE UNIQUE INDEX "PartnerSettlement_partnerType_labId_cycleKey_key" ON "PartnerSettlement"("partnerType", "labId", "cycleKey");
ALTER TABLE "PartnerSettlement"
    ADD CONSTRAINT "PartnerSettlement_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerSettlement"
    ADD CONSTRAINT "PartnerSettlement_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PartnerSettlementLine" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "labOrderId" TEXT,
    "grossPaise" BIGINT NOT NULL,
    "refundPaise" BIGINT NOT NULL DEFAULT 0,
    "commissionPaise" BIGINT NOT NULL,
    "effectiveRateBps" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerSettlementLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PartnerSettlementLine_source_check" CHECK (
        ("appointmentId" IS NOT NULL AND "labOrderId" IS NULL)
        OR ("labOrderId" IS NOT NULL AND "appointmentId" IS NULL)
    )
);
CREATE INDEX "PartnerSettlementLine_settlementId_idx" ON "PartnerSettlementLine"("settlementId");
CREATE UNIQUE INDEX "PartnerSettlementLine_appointmentId_key" ON "PartnerSettlementLine"("appointmentId");
CREATE UNIQUE INDEX "PartnerSettlementLine_labOrderId_key" ON "PartnerSettlementLine"("labOrderId");
ALTER TABLE "PartnerSettlementLine"
    ADD CONSTRAINT "PartnerSettlementLine_settlementId_fkey"
    FOREIGN KEY ("settlementId") REFERENCES "PartnerSettlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PartnerSettlementLine"
    ADD CONSTRAINT "PartnerSettlementLine_appointmentId_fkey"
    FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerSettlementLine"
    ADD CONSTRAINT "PartnerSettlementLine_labOrderId_fkey"
    FOREIGN KEY ("labOrderId") REFERENCES "LabOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PartnerPayout" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "partnerType" TEXT NOT NULL,
    "doctorId" TEXT,
    "labId" TEXT,
    "amountPaise" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "method" TEXT NOT NULL DEFAULT 'RAZORPAYX',
    "providerRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "failureReason" TEXT,
    "initiatedBy" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PartnerPayout_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PartnerPayout_partnerType_createdAt_idx" ON "PartnerPayout"("partnerType", "createdAt");
CREATE INDEX "PartnerPayout_status_idx" ON "PartnerPayout"("status");
CREATE UNIQUE INDEX "PartnerPayout_settlementId_key" ON "PartnerPayout"("settlementId");
CREATE UNIQUE INDEX "PartnerPayout_idempotencyKey_key" ON "PartnerPayout"("idempotencyKey");
ALTER TABLE "PartnerPayout"
    ADD CONSTRAINT "PartnerPayout_settlementId_fkey"
    FOREIGN KEY ("settlementId") REFERENCES "PartnerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPayout"
    ADD CONSTRAINT "PartnerPayout_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPayout"
    ADD CONSTRAINT "PartnerPayout_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PartnerPayoutLedgerEntry" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT,
    "payoutId" TEXT,
    "partnerType" TEXT NOT NULL,
    "doctorId" TEXT,
    "labId" TEXT,
    "account" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "memo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PartnerPayoutLedgerEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PartnerPayoutLedgerEntry_amount_check" CHECK ("amountPaise" > 0)
);
CREATE INDEX "PartnerPayoutLedgerEntry_settlementId_idx" ON "PartnerPayoutLedgerEntry"("settlementId");
CREATE INDEX "PartnerPayoutLedgerEntry_payoutId_idx" ON "PartnerPayoutLedgerEntry"("payoutId");
CREATE INDEX "PartnerPayoutLedgerEntry_partnerType_createdAt_idx" ON "PartnerPayoutLedgerEntry"("partnerType", "createdAt");
CREATE INDEX "PartnerPayoutLedgerEntry_account_idx" ON "PartnerPayoutLedgerEntry"("account");
ALTER TABLE "PartnerPayoutLedgerEntry"
    ADD CONSTRAINT "PartnerPayoutLedgerEntry_settlementId_fkey"
    FOREIGN KEY ("settlementId") REFERENCES "PartnerSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPayoutLedgerEntry"
    ADD CONSTRAINT "PartnerPayoutLedgerEntry_payoutId_fkey"
    FOREIGN KEY ("payoutId") REFERENCES "PartnerPayout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPayoutLedgerEntry"
    ADD CONSTRAINT "PartnerPayoutLedgerEntry_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "Doctor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PartnerPayoutLedgerEntry"
    ADD CONSTRAINT "PartnerPayoutLedgerEntry_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
