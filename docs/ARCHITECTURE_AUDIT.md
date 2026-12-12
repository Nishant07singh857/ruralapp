# Architecture Audit: Rural Healthcare Operating System

## Executive Summary
The current system (MVP) uses Next.js with Prisma and PostgreSQL. It implements basic user authentication, pharmacy creation, doctor prescriptions, and medicine orders. However, it lacks the enterprise-grade immutability, financial precision, and robust healthcare auditability required for a regulatory-compliant platform.

## 1. Authentication & Users
- **Current:** Single User table with a ole String enum field.
- **Issues:** Lack of RBAC with multiple roles per user. User handles passwords via bcrypt locally in DB.
- **Action:** Transition to Role, UserRole, and separate UserDevice tracking. Move away from flat ole string.

## 2. Addresses & Geography
- **Current:** Addresses are flattened strings (e.g., Patient.address, Patient.city, Patient.latitude, Pharmacy.address).
- **Issues:** No centralized address resolution, no PostGIS spatial indexing for fast radius queries.
- **Action:** Create Address model. Use UserAddress and PharmacyAddress. Integrate PostGIS geography(Point,4326) for radius lookups.

## 3. Patient & Consent
- **Current:** Patient and Consent exist, but consent is a simple model without historical events. Family members are not strictly modeled for granular access control.
- **Issues:** No immutable history for consent revocations.
- **Action:** Introduce FamilyMember, FamilyMemberAccess, ConsentPurpose, ConsentEvent.

## 4. Doctor & Clinic
- **Current:** Doctor has a ownedPharmacies Pharmacy[] (1-to-M).
- **Issues:** A doctor can own multiple clinics, but cannot work as a consultant at a third-party clinic efficiently.
- **Action:** Introduce DoctorClinic (Many-to-Many) with elationshipType (OWNER, CONSULTANT, etc.). Add DoctorClinicSchedule for per-clinic availability.

## 5. Pharmacy & Inventory
- **Current:** Pharmacy has flat fields. PharmacyInventory (not strictly defined with robust ledgers) tracks stock.
- **Issues:** Lack of concurrency control. No StockReservation model.
- **Action:** Implement PharmacyStock, MedicineBatch, InventoryTransaction (ledger), and StockReservation with locking.

## 6. Medicine Catalog
- **Current:** Flat Medicine table.
- **Issues:** No distinction between the generic molecule, the packaged product, and the batch.
- **Action:** Introduce MedicinePackage, Ingredient, MedicineIngredient.

## 7. Prescriptions
- **Current:** Prescription and PrescriptionItem.
- **Issues:** Mutable. No version history.
- **Action:** Introduce PrescriptionVersion, PrescriptionAccessLog, and PrescriptionStatusHistory for immutability.

## 8. Network & Pharmacy Matching
- **Current:** MedicineRequest with a flat string medicineName. PharmacyResponse exists.
- **Issues:** Requesting multiple medicines requires multiple requests. No availability snapshotting.
- **Action:** Introduce MedicineSearchRequest -> MedicineRequestItem. Add MedicineAvailabilitySnapshot.

## 9. Orders & Finance
- **Current:** Order and Payment. Flat fields. Uses floating-point (Float) for prices.
- **Issues:** Floating-point math causes precision errors in finance. No robust order status history.
- **Action:** Migrate all money fields to BIGINT paise. Implement OrderGroup, OrderFulfilment, and OrderStatusHistory.

## 10. Notifications, Events & Audit
- **Current:** Basic Notification table. No domain event architecture.
- **Issues:** No central audit log for healthcare traceability.
- **Action:** Implement DomainEvent and AuditLog.

## Migration Strategy (Phase 39)
The transition will be performed sequentially using Prisma migrations. 
1. Append new tables without dropping existing ones.
2. Backfill data into new structures.
3. Migrate API logic to new structures.
4. Drop deprecated tables/columns in a final sweep.
