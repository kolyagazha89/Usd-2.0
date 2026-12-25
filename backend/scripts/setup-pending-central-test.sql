-- CI fixture only, after migrating the fresh loopback central PG18. NOT a migration.
DO $$ BEGIN
 IF current_database()<>'usd_return_ci' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
    OR current_setting('server_version_num')::integer/10000<>18
    OR EXISTS (SELECT 1 FROM public."Stage") THEN RAISE EXCEPTION 'not an empty loopback fixture'; END IF;
END $$;
CREATE ROLE usd_pending_apply_ci LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'pending-apply-ci-only';
ALTER DATABASE usd_return_ci SET usd.rehearsal='pending_return_823';
GRANT SELECT ON "Season","Stage","AuditLog","VenueSyncAuthorization","Registration","RegistrationNumber","RegistrationClass","Class","Direction","StageClass","Car","ParticipantMergeRedirect","Disqualification","Result","Inspection","ParticipantStageInspection" TO usd_pending_apply_ci;
GRANT INSERT ON "RegistrationNumber","RegistrationClass","AuditLog" TO usd_pending_apply_ci;
GRANT UPDATE("acceptedAt","lastJournalHash") ON "VenueSyncAuthorization" TO usd_pending_apply_ci;
GRANT UPDATE(status,"participantNumber") ON "Registration" TO usd_pending_apply_ci;
-- PostgreSQL requires one UPDATE column privilege for SELECT ... FOR [KEY] SHARE/UPDATE.
GRANT UPDATE(id) ON "Season","Stage","AuditLog","Car","Class","Direction","StageClass" TO usd_pending_apply_ci;
