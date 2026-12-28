-- FK indexes for partner settlement/payout lookups by doctor/lab.
CREATE INDEX IF NOT EXISTS "PartnerSettlement_doctorId_idx" ON "PartnerSettlement"("doctorId");
CREATE INDEX IF NOT EXISTS "PartnerSettlement_labId_idx" ON "PartnerSettlement"("labId");
CREATE INDEX IF NOT EXISTS "PartnerPayout_doctorId_idx" ON "PartnerPayout"("doctorId");
CREATE INDEX IF NOT EXISTS "PartnerPayout_labId_idx" ON "PartnerPayout"("labId");
CREATE INDEX IF NOT EXISTS "PartnerPayoutLedgerEntry_doctorId_idx" ON "PartnerPayoutLedgerEntry"("doctorId");
CREATE INDEX IF NOT EXISTS "PartnerPayoutLedgerEntry_labId_idx" ON "PartnerPayoutLedgerEntry"("labId");
