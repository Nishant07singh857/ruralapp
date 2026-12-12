-- Product-60d (worker D): radius broadcast targets, refill schedules,
-- support SLA fields. ADDITIVE ONLY: new tables + nullable/defaulted
-- columns + indexes. Hand-written to match prisma/schema.prisma additions
-- (prisma migrate dev unavailable in the build env: engine download).
-- No data backfill: legacy rows keep NULL SLA/responseDueAt and APIs
-- derive due times from createdAt + priority (src/lib/support-sla.ts).

-- MedicineRequest: response SLA deadline (createdAt + 30min for new rows)
ALTER TABLE "MedicineRequest" ADD COLUMN "responseDueAt" TIMESTAMP(3);

-- PharmacyResponse: ranking snapshot
ALTER TABLE "PharmacyResponse" ADD COLUMN "distanceKm" DOUBLE PRECISION;
ALTER TABLE "PharmacyResponse" ADD COLUMN "rankScore" DOUBLE PRECISION;

-- SupportTicket: SLA fields
ALTER TABLE "SupportTicket" ADD COLUMN "firstResponseDueAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "resolutionDueAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "firstRespondedAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "resolvedAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "slaBreachedAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "escalatedAt" TIMESTAMP(3);
ALTER TABLE "SupportTicket" ADD COLUMN "escalationLevel" INTEGER DEFAULT 0 NOT NULL;

CREATE INDEX "SupportTicket_status_resolutionDueAt_idx" ON "SupportTicket"("status", "resolutionDueAt");
CREATE INDEX "SupportTicket_status_firstResponseDueAt_idx" ON "SupportTicket"("status", "firstResponseDueAt");

-- Radius broadcast targets
CREATE TABLE "MedicineRequestBroadcastTarget" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "pharmacyId" TEXT NOT NULL,
    "distanceKm" DOUBLE PRECISION,
    "matchType" TEXT DEFAULT 'GEO' NOT NULL,
    "status" TEXT DEFAULT 'NOTIFIED' NOT NULL,
    "notifiedAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT "MedicineRequestBroadcastTarget_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MedicineRequestBroadcastTarget_requestId_pharmacyId_key" ON "MedicineRequestBroadcastTarget"("requestId", "pharmacyId");
CREATE INDEX "MedicineRequestBroadcastTarget_pharmacyId_status_idx" ON "MedicineRequestBroadcastTarget"("pharmacyId", "status");
CREATE INDEX "MedicineRequestBroadcastTarget_status_expiresAt_idx" ON "MedicineRequestBroadcastTarget"("status", "expiresAt");

ALTER TABLE "MedicineRequestBroadcastTarget" ADD CONSTRAINT "MedicineRequestBroadcastTarget_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MedicineRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MedicineRequestBroadcastTarget" ADD CONSTRAINT "MedicineRequestBroadcastTarget_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Refill schedules
CREATE TABLE "RefillSchedule" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "medicineId" TEXT,
    "medicineName" TEXT NOT NULL,
    "quantity" INTEGER DEFAULT 1 NOT NULL,
    "pharmacyId" TEXT,
    "prescriptionId" TEXT,
    "sourceOrderId" TEXT,
    "daysSupply" INTEGER DEFAULT 30 NOT NULL,
    "lastDeliveredAt" TIMESTAMP(3),
    "nextDueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT DEFAULT 'ACTIVE' NOT NULL,
    "lastRemindedAt" TIMESTAMP(3),
    "reminderCount" INTEGER DEFAULT 0 NOT NULL,
    "snoozedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RefillSchedule_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RefillSchedule_patientId_medicineName_key" ON "RefillSchedule"("patientId", "medicineName");
CREATE INDEX "RefillSchedule_patientId_status_idx" ON "RefillSchedule"("patientId", "status");
CREATE INDEX "RefillSchedule_status_nextDueAt_idx" ON "RefillSchedule"("status", "nextDueAt");

ALTER TABLE "RefillSchedule" ADD CONSTRAINT "RefillSchedule_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RefillSchedule" ADD CONSTRAINT "RefillSchedule_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CHECK constraints (status vocabularies, same convention as baseline)
ALTER TABLE "MedicineRequestBroadcastTarget" ADD CONSTRAINT "MedicineRequestBroadcastTarget_status_check" CHECK ("status" IN ('NOTIFIED','RESPONDED','SELECTED','EXPIRED') AND "matchType" IN ('GEO','CITY','PINCODE') AND ("distanceKm" IS NULL OR "distanceKm" >= 0));
ALTER TABLE "RefillSchedule" ADD CONSTRAINT "RefillSchedule_status_check" CHECK ("status" IN ('ACTIVE','PAUSED','COMPLETED','CANCELLED') AND "daysSupply" > 0 AND "quantity" > 0 AND "reminderCount" >= 0);
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_priority_check" CHECK ("priority" IN ('LOW','NORMAL','HIGH','URGENT') AND "escalationLevel" >= 0);
