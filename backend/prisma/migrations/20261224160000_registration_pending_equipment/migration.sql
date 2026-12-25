-- Reader-first expansion, candidate only. Do not deploy before review of
-- rollback with pending rows and the full central/LAN compatibility contract.
BEGIN;
ALTER TABLE "Registration" ALTER COLUMN "configurationVersionId" DROP NOT NULL;
-- The old SET NULL action failed whenever its referencing NOT NULL column
-- existed. Retain the data protection explicitly as the column becomes optional.
ALTER TABLE "Registration" DROP CONSTRAINT "Registration_configurationVersionId_fkey";
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_configurationVersionId_fkey"
 FOREIGN KEY ("configurationVersionId") REFERENCES "CarConfigurationVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_pending_equipment_check" CHECK (
 "configurationVersionId" IS NOT NULL OR (
  source='ON_SITE'
  AND jsonb_typeof("configurationSnapshot")='object'
  AND "configurationSnapshot" @> '{"configurationPending":true,"entryEquipmentNotProvided":true}'::jsonb
  AND CASE WHEN jsonb_typeof("configurationSnapshot")='object' THEN
   ("configurationSnapshot" - ARRAY['configurationPending','entryEquipmentNotProvided','postStageCompletion']::text[]) = '{}'::jsonb
   AND (NOT ("configurationSnapshot" ? 'postStageCompletion') OR (
    jsonb_typeof("configurationSnapshot"->'postStageCompletion')='object'
    AND COALESCE("configurationSnapshot"->'postStageCompletion'->>'versionId','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   )) ELSE false END
 ));
ALTER TABLE "VenueSyncAuthorization" ADD COLUMN "packageFormat" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "VenueSyncAuthorization" ADD CONSTRAINT "VenueSyncAuthorization_package_format_check" CHECK ("packageFormat" IN (1,2));
COMMIT;
