-- ASHA panel (21 Dec 2026) — plan: swasth-asha-panel-plan.md
-- ASHA_WORKER role ko apna panel: worker, parivaar (household), sadasya
-- (maa/bachcha/adult), visit (khatra jaanch nateeja), referral chain
-- (SENT -> SEEN -> LAB -> DISPENSED -> CLOSED) doctor panel tak.
-- Status/kind/result String + CHECK (schema ka maujooda pattern).
-- clientId unique: offline sync idempotent, duplicate visit/referral nahi.
-- Haath likhi SQL, prisma/schema.prisma ke ASHA models se match karti hai.

CREATE TABLE "AshaWorker" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "village" TEXT NOT NULL,
    "block" TEXT,
    "district" TEXT,
    "state" TEXT,
    "language" TEXT DEFAULT 'hi' NOT NULL,
    "active" BOOLEAN DEFAULT true NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AshaWorker_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AshaHousehold" (
    "id" TEXT NOT NULL,
    "ashaId" TEXT NOT NULL,
    "headName" TEXT NOT NULL,
    "landmark" TEXT,
    "village" TEXT,
    "phone" TEXT,
    "consentGiven" BOOLEAN DEFAULT false NOT NULL,
    "consentAt" TIMESTAMP(3),
    "demo" BOOLEAN DEFAULT false NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AshaHousehold_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AshaMember" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "dob" TIMESTAMP(3),
    "edd" TIMESTAMP(3),
    "pregnancyWeek" INTEGER,
    "highRisk" JSONB,
    "birthWeightKg" DOUBLE PRECISION,
    "patientUserId" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AshaMember_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AshaMember_kind_check" CHECK ("kind" IN ('MOTHER','CHILD','ADULT')),
    CONSTRAINT "AshaMember_pregnancyWeek_check" CHECK ("pregnancyWeek" IS NULL OR ("pregnancyWeek" >= 0 AND "pregnancyWeek" <= 45)),
    CONSTRAINT "AshaMember_birthWeightKg_check" CHECK ("birthWeightKg" IS NULL OR ("birthWeightKg" > 0 AND "birthWeightKg" < 10))
);

CREATE TABLE "AshaVisit" (
    "id" TEXT NOT NULL,
    "ashaId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "visitType" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "systolic" INTEGER,
    "diastolic" INTEGER,
    "tempC" DOUBLE PRECISION,
    "weightKg" DOUBLE PRECISION,
    "result" TEXT NOT NULL,
    "reasons" JSONB NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "AshaVisit_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AshaVisit_result_check" CHECK ("result" IN ('RED','YELLOW','GREEN')),
    CONSTRAINT "AshaVisit_bp_check" CHECK (
        ("systolic" IS NULL OR ("systolic" >= 40 AND "systolic" <= 300)) AND
        ("diastolic" IS NULL OR ("diastolic" >= 20 AND "diastolic" <= 200))
    ),
    CONSTRAINT "AshaVisit_tempC_check" CHECK ("tempC" IS NULL OR ("tempC" >= 25 AND "tempC" <= 45)),
    CONSTRAINT "AshaVisit_weightKg_check" CHECK ("weightKg" IS NULL OR ("weightKg" > 0 AND "weightKg" < 300))
);

CREATE TABLE "AshaReferral" (
    "id" TEXT NOT NULL,
    "ashaId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "visitId" TEXT,
    "clientId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "signs" JSONB NOT NULL,
    "urgency" TEXT NOT NULL,
    "status" TEXT DEFAULT 'SENT' NOT NULL,
    "doctorId" TEXT,
    "doctorNote" TEXT,
    "seenAt" TIMESTAMP(3),
    "labAt" TIMESTAMP(3),
    "dispensedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AshaReferral_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AshaReferral_urgency_check" CHECK ("urgency" IN ('RED','YELLOW')),
    CONSTRAINT "AshaReferral_status_check" CHECK ("status" IN ('SENT','SEEN','LAB','DISPENSED','CLOSED'))
);

CREATE TABLE "AshaReferralEvent" (
    "id" TEXT NOT NULL,
    "referralId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "AshaReferralEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AshaReferralEvent_status_check" CHECK ("status" IN ('SENT','SEEN','LAB','DISPENSED','CLOSED'))
);

CREATE UNIQUE INDEX "AshaWorker_userId_key" ON "AshaWorker"("userId");
CREATE INDEX "AshaWorker_village_idx" ON "AshaWorker"("village");
CREATE INDEX "AshaWorker_active_idx" ON "AshaWorker"("active");

CREATE INDEX "AshaHousehold_ashaId_idx" ON "AshaHousehold"("ashaId");
CREATE INDEX "AshaHousehold_ashaId_createdAt_idx" ON "AshaHousehold"("ashaId", "createdAt");

CREATE INDEX "AshaMember_householdId_idx" ON "AshaMember"("householdId");
CREATE INDEX "AshaMember_householdId_kind_idx" ON "AshaMember"("householdId", "kind");
CREATE INDEX "AshaMember_patientUserId_idx" ON "AshaMember"("patientUserId");

CREATE UNIQUE INDEX "AshaVisit_clientId_key" ON "AshaVisit"("clientId");
CREATE INDEX "AshaVisit_ashaId_createdAt_idx" ON "AshaVisit"("ashaId", "createdAt");
CREATE INDEX "AshaVisit_memberId_recordedAt_idx" ON "AshaVisit"("memberId", "recordedAt");
CREATE INDEX "AshaVisit_result_createdAt_idx" ON "AshaVisit"("result", "createdAt");

CREATE UNIQUE INDEX "AshaReferral_clientId_key" ON "AshaReferral"("clientId");
CREATE INDEX "AshaReferral_ashaId_createdAt_idx" ON "AshaReferral"("ashaId", "createdAt");
CREATE INDEX "AshaReferral_memberId_idx" ON "AshaReferral"("memberId");
CREATE INDEX "AshaReferral_visitId_idx" ON "AshaReferral"("visitId");
CREATE INDEX "AshaReferral_status_createdAt_idx" ON "AshaReferral"("status", "createdAt");
CREATE INDEX "AshaReferral_doctorId_idx" ON "AshaReferral"("doctorId");

CREATE INDEX "AshaReferralEvent_referralId_createdAt_idx" ON "AshaReferralEvent"("referralId", "createdAt");
CREATE INDEX "AshaReferralEvent_status_createdAt_idx" ON "AshaReferralEvent"("status", "createdAt");

ALTER TABLE "AshaWorker" ADD CONSTRAINT "AshaWorker_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaHousehold" ADD CONSTRAINT "AshaHousehold_ashaId_fkey"
    FOREIGN KEY ("ashaId") REFERENCES "AshaWorker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaMember" ADD CONSTRAINT "AshaMember_householdId_fkey"
    FOREIGN KEY ("householdId") REFERENCES "AshaHousehold"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaVisit" ADD CONSTRAINT "AshaVisit_ashaId_fkey"
    FOREIGN KEY ("ashaId") REFERENCES "AshaWorker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaVisit" ADD CONSTRAINT "AshaVisit_memberId_fkey"
    FOREIGN KEY ("memberId") REFERENCES "AshaMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaReferral" ADD CONSTRAINT "AshaReferral_ashaId_fkey"
    FOREIGN KEY ("ashaId") REFERENCES "AshaWorker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaReferral" ADD CONSTRAINT "AshaReferral_memberId_fkey"
    FOREIGN KEY ("memberId") REFERENCES "AshaMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AshaReferral" ADD CONSTRAINT "AshaReferral_visitId_fkey"
    FOREIGN KEY ("visitId") REFERENCES "AshaVisit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AshaReferralEvent" ADD CONSTRAINT "AshaReferralEvent_referralId_fkey"
    FOREIGN KEY ("referralId") REFERENCES "AshaReferral"("id") ON DELETE CASCADE ON UPDATE CASCADE;
