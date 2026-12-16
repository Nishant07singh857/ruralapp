-- HIGH item 17: appointment double-booking defence-in-depth.
-- The application claims a slot atomically (transaction +
-- pg_advisory_xact_lock per doctor, src/app/api/v1/appointments/route.ts),
-- which also covers overlapping-but-not-identical start times. This
-- partial unique index additionally makes an exact same-start double
-- booking impossible at the DB level even if application code regresses.
--
-- BEFORE APPLYING: check for existing exact-slot duplicates among active
-- appointments; index creation fails while any exist (resolve by
-- cancelling/rescheduling the later booking with the patient):
--   SELECT "doctorId", "scheduledAt", COUNT(*) FROM "Appointment"
--   WHERE "status" IN ('SCHEDULED','CONFIRMED','IN_PROGRESS')
--   GROUP BY 1,2 HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS "Appointment_doctor_slot_active_key"
  ON "Appointment" ("doctorId", "scheduledAt")
  WHERE "status" IN ('SCHEDULED', 'CONFIRMED', 'IN_PROGRESS');
