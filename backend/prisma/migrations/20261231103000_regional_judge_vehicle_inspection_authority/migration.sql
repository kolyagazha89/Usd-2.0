-- Separate disabled-by-default exact-stage inspection-create authority. No seed,
-- mode change, legacy/global role/grant, country enablement or operation write.
CREATE TYPE "RegionalJudgeInspectionAuthorityKind" AS ENUM ('ACTIVE_INSPECTION_CREATE','REVOKED_INSPECTION_CREATE');
CREATE TABLE "RegionalJudgeInspectionAuthority" (
  "operationId" UUID NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "generation" INTEGER NOT NULL,
  "kind" "RegionalJudgeInspectionAuthorityKind" NOT NULL,
  "previousOperationId" UUID,
  "previousReceiptDigest" CHAR(64),
  "calendarOperationId" UUID NOT NULL,
  "calendarReceiptDigest" CHAR(64) NOT NULL,
  "countryCode" VARCHAR(2) NOT NULL,
  "seriesCode" VARCHAR(32) NOT NULL,
  "stageId" TEXT NOT NULL,
  "draftRevision" UUID NOT NULL,
  "policyDigest" CHAR(64) NOT NULL,
  "activationReleaseSha" CHAR(40) NOT NULL,
  "requestDigest" CHAR(64) NOT NULL,
  "revokedSessionCount" INTEGER NOT NULL,
  "receiptDigest" CHAR(64) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RegionalJudgeInspectionAuthority_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RegionalJudgeInspectionAuthority_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT "RegionalJudgeInspectionAuthority_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND length("stageId") BETWEEN 1 AND 128),
  CONSTRAINT "RegionalJudgeInspectionAuthority_generation_check" CHECK (("generation"=1 AND "kind"='ACTIVE_INSPECTION_CREATE' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR ("generation"=2 AND "kind"='REVOKED_INSPECTION_CREATE' AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId")),
  CONSTRAINT "RegionalJudgeInspectionAuthority_digest_check" CHECK ("calendarReceiptDigest" ~ '^[a-f0-9]{64}$' AND "policyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
  CONSTRAINT "RegionalJudgeInspectionAuthority_count_check" CHECK ("revokedSessionCount">=0),
  CONSTRAINT "RegionalJudgeInspectionAuthority_actor_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId")
);
CREATE UNIQUE INDEX "RegionalJudgeInspectionAuthority_userId_generation_key" ON "RegionalJudgeInspectionAuthority"("userId","generation");
CREATE INDEX "RegionalJudgeInspectionAuthority_actorId_idx" ON "RegionalJudgeInspectionAuthority"("actorId");
CREATE FUNCTION usd_regional_judge_inspection_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'regional judge authority cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.regional_judge_inspection_erase_user',true)=OLD."actorId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.regional_judge_inspection_erase_user',true)=OLD."userId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'regional judge authority is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "RegionalJudgeInspectionAuthority_immutable" BEFORE UPDATE OR DELETE ON "RegionalJudgeInspectionAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_judge_inspection_immutable();
CREATE TRIGGER "RegionalJudgeInspectionAuthority_no_truncate" BEFORE TRUNCATE ON "RegionalJudgeInspectionAuthority" FOR EACH STATEMENT EXECUTE FUNCTION usd_regional_judge_inspection_immutable();
CREATE FUNCTION usd_regional_judge_inspection_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous "RegionalJudgeInspectionAuthority"%ROWTYPE; calendar "RegionalStaffReadAuthority"%ROWTYPE; target "User"%ROWTYPE;
BEGIN
 IF NEW."actorId" IS NULL THEN RAISE EXCEPTION 'regional judge authority requires actor' USING ERRCODE='23514'; END IF;
 SELECT * INTO target FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO previous FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=NEW."userId" ORDER BY "generation" DESC LIMIT 1;
 IF NOT FOUND THEN
  SELECT * INTO calendar FROM "RegionalStaffReadAuthority" WHERE "userId"=NEW."userId" ORDER BY "generation" DESC LIMIT 1;
  IF NEW."generation"<>1 OR NEW."kind"<>'ACTIVE_INSPECTION_CREATE' OR target.role<>'PARTICIPANT' OR target."sportAuthorityMode"<>'SCOPED' OR target."isActive" IS NOT TRUE OR target."emailVerifiedAt" IS NULL OR target."customRoleId" IS NOT NULL OR target."regionalReadAuthorityRevision" IS DISTINCT FROM NEW."calendarOperationId" OR calendar."kind" IS DISTINCT FROM 'ACTIVE_READ_ONLY'::"RegionalStaffReadAuthorityKind" OR calendar.role IS DISTINCT FROM 'JUDGE'::"RegionalStaffDraftRole" OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision") IS DISTINCT FROM (calendar."operationId",calendar."receiptDigest",calendar."countryCode",calendar."seriesCode",calendar."stageId",calendar."draftRevision") THEN RAISE EXCEPTION 'invalid initial regional judge authority' USING ERRCODE='23514'; END IF;
 ELSIF previous."kind"<>'ACTIVE_INSPECTION_CREATE' OR NEW."generation"<>2 OR NEW."kind"<>'REVOKED_INSPECTION_CREATE' OR NEW."previousOperationId" IS DISTINCT FROM previous."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM previous."receiptDigest" OR NEW."createdAt"<previous."createdAt" OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision",NEW."policyDigest",NEW."activationReleaseSha") IS DISTINCT FROM (previous."calendarOperationId",previous."calendarReceiptDigest",previous."countryCode",previous."seriesCode",previous."stageId",previous."draftRevision",previous."policyDigest",previous."activationReleaseSha") THEN
  RAISE EXCEPTION 'invalid terminal regional judge authority' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "RegionalJudgeInspectionAuthority_append" BEFORE INSERT ON "RegionalJudgeInspectionAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_judge_inspection_append();
-- The dedicated operation's existing AuditLog receipt is globally unique
-- and indexed without adding any authority to other audit event types.
CREATE UNIQUE INDEX "AuditLog_regional_judge_vehicle_operation_key"
 ON "AuditLog" ((metadata->>'operationId'))
 WHERE action='REGIONAL_JUDGE_VEHICLE_INSPECTION_CREATED';
