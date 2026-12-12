-- Drill fixes (staging drill 2026-12-12, defects D1/D2/D5/D6).
-- D1: 21 FKs from 20261212150000_worldclass_180d were created without
--     ON DELETE (NO ACTION) while schema.prisma expects RESTRICT/SET NULL.
-- D2: 15 tables' createdAt missing DEFAULT CURRENT_TIMESTAMP (+ Review
--     updatedAt had a spurious default). D1+D2 SQL below is verbatim
--     `prisma migrate diff` output (DB -> schema), so diff is clean after.
-- D5: 51 FK columns had no leading index; @@index added in schema.prisma.
--     Plain CREATE INDEX here because Prisma migrations run in a
--     transaction (CONCURRENTLY is not allowed inside one). On a large
--     production table, pre-create these indexes with
--     CREATE INDEX CONCURRENTLY using the same names before deploying;
--     the migration's CREATE INDEX will then... (it would fail on name
--     clash) — so for prod, either accept the brief write lock (tables
--     are small at launch) or split this migration. Documented, not hidden.
-- D6: CHECK vocabularies (see section below).

-- ===== D1 + D2 (prisma migrate diff, verbatim) =====
-- DropForeignKey
ALTER TABLE "ColdChainEvidence" DROP CONSTRAINT "ColdChainEvidence_pharmacyId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainQuarantine" DROP CONSTRAINT "ColdChainQuarantine_medicineBatchId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainQuarantine" DROP CONSTRAINT "ColdChainQuarantine_orderId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainQuarantine" DROP CONSTRAINT "ColdChainQuarantine_pharmacyId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainQuarantine" DROP CONSTRAINT "ColdChainQuarantine_pharmacyStockId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainTempLog" DROP CONSTRAINT "ColdChainTempLog_medicineBatchId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainTempLog" DROP CONSTRAINT "ColdChainTempLog_medicineId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainTempLog" DROP CONSTRAINT "ColdChainTempLog_pharmacyId_fkey";

-- DropForeignKey
ALTER TABLE "ColdChainTempLog" DROP CONSTRAINT "ColdChainTempLog_pharmacyStockId_fkey";

-- DropForeignKey
ALTER TABLE "Experiment" DROP CONSTRAINT "Experiment_createdById_fkey";

-- DropForeignKey
ALTER TABLE "InsuranceClaim" DROP CONSTRAINT "InsuranceClaim_appointmentId_fkey";

-- DropForeignKey
ALTER TABLE "InsuranceClaim" DROP CONSTRAINT "InsuranceClaim_labOrderId_fkey";

-- DropForeignKey
ALTER TABLE "InsuranceClaim" DROP CONSTRAINT "InsuranceClaim_orderId_fkey";

-- DropForeignKey
ALTER TABLE "InsuranceClaim" DROP CONSTRAINT "InsuranceClaim_policyId_fkey";

-- DropForeignKey
ALTER TABLE "InsuranceClaim" DROP CONSTRAINT "InsuranceClaim_preAuthId_fkey";

-- DropForeignKey
ALTER TABLE "InsurancePreAuth" DROP CONSTRAINT "InsurancePreAuth_appointmentId_fkey";

-- DropForeignKey
ALTER TABLE "InsurancePreAuth" DROP CONSTRAINT "InsurancePreAuth_labOrderId_fkey";

-- DropForeignKey
ALTER TABLE "InsurancePreAuth" DROP CONSTRAINT "InsurancePreAuth_orderId_fkey";

-- DropForeignKey
ALTER TABLE "InsurancePreAuth" DROP CONSTRAINT "InsurancePreAuth_policyId_fkey";

-- DropForeignKey
ALTER TABLE "LabQcLog" DROP CONSTRAINT "LabQcLog_testId_fkey";

-- DropForeignKey
ALTER TABLE "LabSampleRejection" DROP CONSTRAINT "LabSampleRejection_labId_fkey";

-- AlterTable
ALTER TABLE "AbdmConsentArtefact" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "AbdmConsentEvent" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ColdChainEvidence" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ColdChainQuarantine" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ColdChainTempLog" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Experiment" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InsuranceClaim" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InsuranceDocument" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InsurancePolicy" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InsurancePreAuth" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InsuranceStatusHistory" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "LabQcLog" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "LabReportVersion" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "LabSampleRejection" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Review" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "UserMfa" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AddForeignKey
ALTER TABLE "InsurancePreAuth" ADD CONSTRAINT "InsurancePreAuth_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "InsurancePolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsurancePreAuth" ADD CONSTRAINT "InsurancePreAuth_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsurancePreAuth" ADD CONSTRAINT "InsurancePreAuth_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsurancePreAuth" ADD CONSTRAINT "InsurancePreAuth_labOrderId_fkey" FOREIGN KEY ("labOrderId") REFERENCES "LabOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "InsurancePolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_preAuthId_fkey" FOREIGN KEY ("preAuthId") REFERENCES "InsurancePreAuth"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_labOrderId_fkey" FOREIGN KEY ("labOrderId") REFERENCES "LabOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainEvidence" ADD CONSTRAINT "ColdChainEvidence_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainTempLog" ADD CONSTRAINT "ColdChainTempLog_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainTempLog" ADD CONSTRAINT "ColdChainTempLog_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "Medicine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainTempLog" ADD CONSTRAINT "ColdChainTempLog_medicineBatchId_fkey" FOREIGN KEY ("medicineBatchId") REFERENCES "MedicineBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainTempLog" ADD CONSTRAINT "ColdChainTempLog_pharmacyStockId_fkey" FOREIGN KEY ("pharmacyStockId") REFERENCES "PharmacyStock"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainQuarantine" ADD CONSTRAINT "ColdChainQuarantine_pharmacyId_fkey" FOREIGN KEY ("pharmacyId") REFERENCES "Pharmacy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainQuarantine" ADD CONSTRAINT "ColdChainQuarantine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainQuarantine" ADD CONSTRAINT "ColdChainQuarantine_medicineBatchId_fkey" FOREIGN KEY ("medicineBatchId") REFERENCES "MedicineBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ColdChainQuarantine" ADD CONSTRAINT "ColdChainQuarantine_pharmacyStockId_fkey" FOREIGN KEY ("pharmacyStockId") REFERENCES "PharmacyStock"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabQcLog" ADD CONSTRAINT "LabQcLog_testId_fkey" FOREIGN KEY ("testId") REFERENCES "LabTest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabSampleRejection" ADD CONSTRAINT "LabSampleRejection_labId_fkey" FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Experiment" ADD CONSTRAINT "Experiment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ===== D5: FK indexes (prisma migrate diff old->new schema) =====
-- CreateIndex
CREATE INDEX "FamilyMember_patientId_idx" ON "FamilyMember"("patientId");

-- CreateIndex
CREATE INDEX "Prescription_doctorId_idx" ON "Prescription"("doctorId");

-- CreateIndex
CREATE INDEX "Prescription_familyMemberId_idx" ON "Prescription"("familyMemberId");

-- CreateIndex
CREATE INDEX "Prescription_pharmacyId_idx" ON "Prescription"("pharmacyId");

-- CreateIndex
CREATE INDEX "PrescriptionItem_prescriptionId_idx" ON "PrescriptionItem"("prescriptionId");

-- CreateIndex
CREATE INDEX "OrderItem_medicineId_idx" ON "OrderItem"("medicineId");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OrderStatusHistory_orderId_idx" ON "OrderStatusHistory"("orderId");

-- CreateIndex
CREATE INDEX "SupportTicket_userId_idx" ON "SupportTicket"("userId");

-- CreateIndex
CREATE INDEX "SupportMessage_ticketId_idx" ON "SupportMessage"("ticketId");

-- CreateIndex
CREATE INDEX "Appointment_doctorId_idx" ON "Appointment"("doctorId");

-- CreateIndex
CREATE INDEX "Appointment_patientId_idx" ON "Appointment"("patientId");

-- CreateIndex
CREATE INDEX "LabTest_labId_idx" ON "LabTest"("labId");

-- CreateIndex
CREATE INDEX "LabOrder_testId_idx" ON "LabOrder"("testId");

-- CreateIndex
CREATE INDEX "Consent_patientId_idx" ON "Consent"("patientId");

-- CreateIndex
CREATE INDEX "UserRole_roleId_idx" ON "UserRole"("roleId");

-- CreateIndex
CREATE INDEX "UserAddress_addressId_idx" ON "UserAddress"("addressId");

-- CreateIndex
CREATE INDEX "PharmacyAddress_addressId_idx" ON "PharmacyAddress"("addressId");

-- CreateIndex
CREATE INDEX "ClinicAddress_addressId_idx" ON "ClinicAddress"("addressId");

-- CreateIndex
CREATE INDEX "FamilyMemberAccess_patientId_idx" ON "FamilyMemberAccess"("patientId");

-- CreateIndex
CREATE INDEX "DoctorRegistration_doctorId_idx" ON "DoctorRegistration"("doctorId");

-- CreateIndex
CREATE INDEX "DoctorQualification_doctorId_idx" ON "DoctorQualification"("doctorId");

-- CreateIndex
CREATE INDEX "DoctorClinic_clinicId_idx" ON "DoctorClinic"("clinicId");

-- CreateIndex
CREATE INDEX "DoctorClinicSchedule_doctorClinicId_idx" ON "DoctorClinicSchedule"("doctorClinicId");

-- CreateIndex
CREATE INDEX "PharmacyMember_userId_idx" ON "PharmacyMember"("userId");

-- CreateIndex
CREATE INDEX "MedicinePackage_medicineId_idx" ON "MedicinePackage"("medicineId");

-- CreateIndex
CREATE INDEX "MedicineBatch_medicinePackageId_idx" ON "MedicineBatch"("medicinePackageId");

-- CreateIndex
CREATE INDEX "PharmacyStock_medicineBatchId_idx" ON "PharmacyStock"("medicineBatchId");

-- CreateIndex
CREATE INDEX "InventoryTransaction_pharmacyId_idx" ON "InventoryTransaction"("pharmacyId");

-- CreateIndex
CREATE INDEX "InventoryTransaction_stockId_idx" ON "InventoryTransaction"("stockId");

-- CreateIndex
CREATE INDEX "PrescriptionVersion_prescriptionId_idx" ON "PrescriptionVersion"("prescriptionId");

-- CreateIndex
CREATE INDEX "PrescriptionDocument_prescriptionId_idx" ON "PrescriptionDocument"("prescriptionId");

-- CreateIndex
CREATE INDEX "PrescriptionAccessLog_prescriptionId_idx" ON "PrescriptionAccessLog"("prescriptionId");

-- CreateIndex
CREATE INDEX "MedicineSearchRequest_patientId_idx" ON "MedicineSearchRequest"("patientId");

-- CreateIndex
CREATE INDEX "MedicineRequestItem_requestId_idx" ON "MedicineRequestItem"("requestId");

-- CreateIndex
CREATE INDEX "MedicineAvailabilitySnapshot_pharmacyId_idx" ON "MedicineAvailabilitySnapshot"("pharmacyId");

-- CreateIndex
CREATE INDEX "OrderFulfilment_orderId_idx" ON "OrderFulfilment"("orderId");

-- CreateIndex
CREATE INDEX "RefillSchedule_pharmacyId_idx" ON "RefillSchedule"("pharmacyId");

-- CreateIndex
CREATE INDEX "InsurancePreAuth_appointmentId_idx" ON "InsurancePreAuth"("appointmentId");

-- CreateIndex
CREATE INDEX "InsurancePreAuth_labOrderId_idx" ON "InsurancePreAuth"("labOrderId");

-- CreateIndex
CREATE INDEX "InsurancePreAuth_orderId_idx" ON "InsurancePreAuth"("orderId");

-- CreateIndex
CREATE INDEX "InsuranceClaim_appointmentId_idx" ON "InsuranceClaim"("appointmentId");

-- CreateIndex
CREATE INDEX "InsuranceClaim_labOrderId_idx" ON "InsuranceClaim"("labOrderId");

-- CreateIndex
CREATE INDEX "InsuranceClaim_orderId_idx" ON "InsuranceClaim"("orderId");

-- CreateIndex
CREATE INDEX "InsuranceClaim_preAuthId_idx" ON "InsuranceClaim"("preAuthId");

-- CreateIndex
CREATE INDEX "ColdChainTempLog_medicineId_idx" ON "ColdChainTempLog"("medicineId");

-- CreateIndex
CREATE INDEX "ColdChainTempLog_pharmacyStockId_idx" ON "ColdChainTempLog"("pharmacyStockId");

-- CreateIndex
CREATE INDEX "ColdChainQuarantine_medicineBatchId_idx" ON "ColdChainQuarantine"("medicineBatchId");

-- CreateIndex
CREATE INDEX "ColdChainQuarantine_pharmacyStockId_idx" ON "ColdChainQuarantine"("pharmacyStockId");

-- CreateIndex
CREATE INDEX "LabQcLog_testId_idx" ON "LabQcLog"("testId");

-- CreateIndex
CREATE INDEX "Experiment_createdById_idx" ON "Experiment"("createdById");


-- ===== D6: CHECK vocabularies =====

-- D6: CHECK vocabularies for major status/role/schedule columns that had
-- none (42 unguarded text columns found in drill census; this covers the
-- safety/money-critical subset + schedule). Vocabularies derived from
-- prisma/schema.prisma comments AND code constants (appointments ALLOWED
-- state machine, src/lib/lab.ts LAB_ORDER_STATUSES, support CATEGORIES,
-- consents SCOPES incl. AI_PROCESSING/MARKETING, coupon FREE_DELIVERY,
-- src/lib/schedule-gate.ts classifySchedule). Existing seed values checked.
-- NOTE: if a production table already holds a value outside these lists,
-- this migration will fail loudly (by design) — fix the row, do not drop
-- the constraint.

-- Schedule vocabulary mirrors classifySchedule(): accepts 'H', 'H1', 'X',
-- 'OTC', 'GSL', 'NONE' with optional 'Schedule ' prefix / case / spacing.
ALTER TABLE "Medicine" ADD CONSTRAINT "Medicine_schedule_check"
  CHECK ("schedule" IS NULL OR upper(regexp_replace(regexp_replace(trim("schedule"), '^schedule[\s-]*', '', 'i'), '[\s-]', '', 'g')) IN ('H','H1','X','OTC','GSL','NONE'));
ALTER TABLE "MedicinePackage" ADD CONSTRAINT "MedicinePackage_schedule_check"
  CHECK ("schedule" IS NULL OR upper(regexp_replace(regexp_replace(trim("schedule"), '^schedule[\s-]*', '', 'i'), '[\s-]', '', 'g')) IN ('H','H1','X','OTC','GSL','NONE'));
-- Schedule H/H1/X must be flagged prescription-required (fail closed).
-- Seed rows Pantop D / Brufen 400 (H1 + prescriptionRequired=false) fixed
-- in prisma/seed.ts in the same change.
ALTER TABLE "Medicine" ADD CONSTRAINT "Medicine_schedule_rx_check"
  CHECK (upper(regexp_replace(regexp_replace(trim(coalesce("schedule",'')), '^schedule[\s-]*', '', 'i'), '[\s-]', '', 'g')) NOT IN ('H','H1','X') OR "prescriptionRequired" = true);
ALTER TABLE "MedicinePackage" ADD CONSTRAINT "MedicinePackage_schedule_rx_check"
  CHECK (upper(regexp_replace(regexp_replace(trim(coalesce("schedule",'')), '^schedule[\s-]*', '', 'i'), '[\s-]', '', 'g')) NOT IN ('H','H1','X') OR "prescriptionRequired" = true);

ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_status_check"
  CHECK ("status" IN ('SCHEDULED','CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED','NO_SHOW'));
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_type_check"
  CHECK ("type" IN ('VIDEO','AUDIO','CHAT','IN_PERSON'));
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_paymentStatus_check"
  CHECK ("paymentStatus" IN ('PENDING','PAID','REFUNDED','FAILED'));
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_status_check"
  CHECK ("status" IN ('BOOKED','SAMPLE_COLLECTED','PROCESSING','REPORT_READY','DELIVERED','CANCELLED'));
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_paymentStatus_check"
  CHECK ("paymentStatus" IN ('PENDING','PAID','REFUNDED','FAILED'));
ALTER TABLE "MedicineRequest" ADD CONSTRAINT "MedicineRequest_status_check"
  CHECK ("status" IN ('OPEN','RESPONDED','SELECTED','EXPIRED','CANCELLED','CONVERTED'));
ALTER TABLE "PharmacyResponse" ADD CONSTRAINT "PharmacyResponse_status_check"
  CHECK ("status" IN ('AVAILABLE','PARTIALLY_AVAILABLE','CAN_SOURCE','NOT_AVAILABLE','SELECTED'));
ALTER TABLE "Prescription" ADD CONSTRAINT "Prescription_status_check"
  CHECK ("status" IN ('UPLOADED','VERIFIED','REJECTED','EXPIRED','PENDING'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_status_check"
  CHECK ("status" IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED'));
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_category_check"
  CHECK ("category" IN ('ORDER','PHARMACY','DOCTOR','PAYMENT','DELIVERY','ACCOUNT','PRESCRIPTION','REFUND','OTHER'));
ALTER TABLE "Inventory" ADD CONSTRAINT "Inventory_availabilityStatus_check"
  CHECK ("availabilityStatus" IN ('AVAILABLE','LIMITED','OUT_OF_STOCK','CAN_SOURCE'));
ALTER TABLE "Order" ADD CONSTRAINT "Order_fulfilmentType_check"
  CHECK ("fulfilmentType" IN ('DELIVERY','PICKUP'));
ALTER TABLE "Review" ADD CONSTRAINT "Review_targetType_check"
  CHECK ("targetType" IN ('PHARMACY','DOCTOR','DELIVERY','LAB'));
ALTER TABLE "Review" ADD CONSTRAINT "Review_rating_check"
  CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "Coupon" ADD CONSTRAINT "Coupon_type_check"
  CHECK ("type" IN ('PERCENTAGE','FLAT','FREE_DELIVERY'));
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_status_check"
  CHECK ("status" IN ('PENDING','REGISTERED','ELIGIBLE','REWARDED','EXPIRED'));
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_status_check"
  CHECK ("status" IN ('ACTIVE','REVOKED','EXPIRED'));
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_scope_check"
  CHECK ("scope" IN ('HEALTH_RECORDS','PRESCRIPTIONS','LAB_REPORTS','CARE_PLAN','ALL','AI_PROCESSING','MARKETING'));
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_granteeType_check"
  CHECK ("granteeType" IN ('DOCTOR','FAMILY_MEMBER','PHARMACY','LAB','AI_PROVIDER','PLATFORM'));
ALTER TABLE "PharmacyMember" ADD CONSTRAINT "PharmacyMember_role_check"
  CHECK ("role" IN ('OWNER','MANAGER','PHARMACIST','STAFF'));

-- Role vocabulary completion (found in staging drill screenshots):
-- LAB_ADMIN/LAB_OPERATOR/SUPPORT_AGENT/ASHA_WORKER are real roles in code
-- but were missing from the baseline CHECK, making lab login impossible.
ALTER TABLE "User" DROP CONSTRAINT "User_role_check";
ALTER TABLE "User" ADD CONSTRAINT "User_role_check" CHECK ("role" IN ('PATIENT','FAMILY_MEMBER','DOCTOR','PHARMACIST','PHARMACY_ADMIN','DELIVERY_PARTNER','LAB_ADMIN','LAB_OPERATOR','SUPPORT_AGENT','ASHA_WORKER','ADMIN','SUPER_ADMIN'));
ALTER TABLE "Consent" DROP CONSTRAINT "Consent_granteeType_check";
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_granteeType_check"
  CHECK ("granteeType" IN ('DOCTOR','FAMILY_MEMBER','PHARMACY','LAB','AI_PROVIDER','PLATFORM','ASHA_WORKER'));
