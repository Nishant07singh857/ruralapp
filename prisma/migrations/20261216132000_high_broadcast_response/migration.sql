-- HIGH item 16: broadcast response defence-in-depth.
-- Application guards (src/lib/broadcast.ts) already enforce consent,
-- positive price/qty and single selection; these constraints make the
-- invariants hold at DB level even if application code regresses.
--
-- BEFORE APPLYING: resolve existing duplicates / multi-selected /
-- non-positive rows, or index/constraint creation fails:
--   SELECT "requestId", "pharmacyId", COUNT(*) FROM "PharmacyResponse" GROUP BY 1,2 HAVING COUNT(*) > 1;
--   SELECT "requestId", COUNT(*) FROM "PharmacyResponse" WHERE "selected" GROUP BY 1 HAVING COUNT(*) > 1;
--   SELECT id FROM "PharmacyResponse" WHERE ("price" IS NOT NULL AND "price" <= 0) OR ("quantity" IS NOT NULL AND "quantity" <= 0);
CREATE UNIQUE INDEX IF NOT EXISTS "PharmacyResponse_request_pharmacy_key"
  ON "PharmacyResponse" ("requestId", "pharmacyId");
CREATE UNIQUE INDEX IF NOT EXISTS "PharmacyResponse_single_selected_key"
  ON "PharmacyResponse" ("requestId")
  WHERE "selected";
ALTER TABLE "PharmacyResponse"
  ADD CONSTRAINT "PharmacyResponse_price_positive" CHECK ("price" IS NULL OR "price" > 0);
ALTER TABLE "PharmacyResponse"
  ADD CONSTRAINT "PharmacyResponse_quantity_positive" CHECK ("quantity" IS NULL OR "quantity" > 0);
