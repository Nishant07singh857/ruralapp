-- DB optimize phase: composite indexes for hot list queries +
-- pg_trgm GIN for medicine contains-search (was seq scan on 5 columns).
-- NOTE: pg_trgm indexes are not modelled in schema.prisma; Prisma
-- migrate diff will want to drop them — keep this migration as the
-- source of truth and do not accept that drop in future diffs.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Order_patientId_createdAt_idx" ON "Order"("patientId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Order_pharmacyId_status_createdAt_idx" ON "Order"("pharmacyId", "status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Order_status_createdAt_idx" ON "Order"("status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "MedicineRequest_status_createdAt_idx" ON "MedicineRequest"("status", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "MedicineRequest_patientId_createdAt_idx" ON "MedicineRequest"("patientId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Notification_userId_read_createdAt_idx" ON "Notification"("userId", "read", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "Appointment_doctorId_scheduledAt_idx" ON "Appointment"("doctorId", "scheduledAt");
CREATE INDEX IF NOT EXISTS "Appointment_patientId_scheduledAt_idx" ON "Appointment"("patientId", "scheduledAt");
CREATE INDEX IF NOT EXISTS "Inventory_medicineId_availabilityStatus_idx" ON "Inventory"("medicineId", "availabilityStatus");
CREATE INDEX IF NOT EXISTS "Inventory_pharmacyId_availabilityStatus_idx" ON "Inventory"("pharmacyId", "availabilityStatus");
CREATE INDEX IF NOT EXISTS "Delivery_partnerId_status_idx" ON "Delivery"("partnerId", "status");

CREATE INDEX IF NOT EXISTS "Medicine_name_trgm_idx" ON "Medicine" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Medicine_genericName_trgm_idx" ON "Medicine" USING gin ("genericName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Medicine_composition_trgm_idx" ON "Medicine" USING gin ("composition" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Medicine_manufacturer_trgm_idx" ON "Medicine" USING gin ("manufacturer" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Medicine_category_trgm_idx" ON "Medicine" USING gin ("category" gin_trgm_ops);
