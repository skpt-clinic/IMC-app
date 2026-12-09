-- Align direct-Supabase form payloads with the columns already used by the app.
-- ServiceType_* flags are nullable booleans; ServiceType stores "Home"/"Clinic".
ALTER TABLE public."Consents"
  ADD COLUMN IF NOT EXISTS "ServiceType_Home" boolean,
  ADD COLUMN IF NOT EXISTS "ServiceType_Clinic" boolean,
  ADD COLUMN IF NOT EXISTS "ServiceType" text;

ALTER TABLE public."BIAssessments"
  ADD COLUMN IF NOT EXISTS "ServiceType_Home" boolean,
  ADD COLUMN IF NOT EXISTS "ServiceType_Clinic" boolean,
  ADD COLUMN IF NOT EXISTS "ServiceType" text;

ALTER TABLE public."OPDRecords"
  ADD COLUMN IF NOT EXISTS "ServiceType" text;

ALTER TABLE public."SOAPNotes"
  ADD COLUMN IF NOT EXISTS "ServiceType" text;

-- Make the added columns immediately available to PostgREST.
NOTIFY pgrst, 'reload schema';
