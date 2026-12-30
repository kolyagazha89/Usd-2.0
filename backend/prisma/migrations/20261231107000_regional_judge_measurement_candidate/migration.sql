-- Separate disabled-by-default exact-stage private measurement authority. No seed,
-- mode change, legacy/global role/grant, country enablement or operation write.
CREATE TYPE "RegionalJudgeMeasurementAuthorityKind" AS ENUM ('ACTIVE_MEASUREMENT_CAPTURE','REVOKED_MEASUREMENT_CAPTURE');
CREATE TABLE "RegionalJudgeMeasurementAuthority" (
  "operationId" UUID NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "actorId" TEXT,
  "generation" INTEGER NOT NULL,
  "kind" "RegionalJudgeMeasurementAuthorityKind" NOT NULL,
  "previousOperationId" UUID,
  "previousReceiptDigest" CHAR(64),
  "inspectionOperationId" UUID NOT NULL,
  "inspectionReceiptDigest" CHAR(64) NOT NULL,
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
  CONSTRAINT "RegionalJudgeMeasurementAuthority_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RegionalJudgeMeasurementAuthority_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE RESTRICT,
  CONSTRAINT "RegionalJudgeMeasurementAuthority_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND length("stageId") BETWEEN 1 AND 128),
  CONSTRAINT "RegionalJudgeMeasurementAuthority_generation_check" CHECK (("generation"=1 AND "kind"='ACTIVE_MEASUREMENT_CAPTURE' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR ("generation"=2 AND "kind"='REVOKED_MEASUREMENT_CAPTURE' AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId")),
  CONSTRAINT "RegionalJudgeMeasurementAuthority_digest_check" CHECK ("inspectionReceiptDigest" ~ '^[a-f0-9]{64}$' AND "policyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
  CONSTRAINT "RegionalJudgeMeasurementAuthority_count_check" CHECK ("revokedSessionCount">=0),
  CONSTRAINT "RegionalJudgeMeasurementAuthority_actor_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId")
);
CREATE UNIQUE INDEX "RegionalJudgeMeasurementAuthority_userId_generation_key" ON "RegionalJudgeMeasurementAuthority"("userId","generation");
CREATE INDEX "RegionalJudgeMeasurementAuthority_actorId_idx" ON "RegionalJudgeMeasurementAuthority"("actorId");
CREATE FUNCTION usd_regional_judge_measurement_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'regional judge authority cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.regional_judge_measurement_erase_user',true)=OLD."actorId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.regional_judge_measurement_erase_user',true)=OLD."userId" AND NOT EXISTS (SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'regional judge authority is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "RegionalJudgeMeasurementAuthority_immutable" BEFORE UPDATE OR DELETE ON "RegionalJudgeMeasurementAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_judge_measurement_immutable();
CREATE TRIGGER "RegionalJudgeMeasurementAuthority_no_truncate" BEFORE TRUNCATE ON "RegionalJudgeMeasurementAuthority" FOR EACH STATEMENT EXECUTE FUNCTION usd_regional_judge_measurement_immutable();
CREATE FUNCTION usd_regional_judge_measurement_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous "RegionalJudgeMeasurementAuthority"%ROWTYPE; insp "RegionalJudgeInspectionAuthority"%ROWTYPE; target "User"%ROWTYPE;
BEGIN
 PERFORM id FROM "User" WHERE id IN (NEW."userId",NEW."actorId") ORDER BY id FOR NO KEY UPDATE;
 IF NEW."actorId" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL) THEN RAISE EXCEPTION 'measurement authority requires central admin' USING ERRCODE='23514'; END IF;
 SELECT * INTO target FROM "User" WHERE id=NEW."userId";
 SELECT * INTO previous FROM "RegionalJudgeMeasurementAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
 IF NOT FOUND THEN
  SELECT * INTO insp FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
  IF NEW.generation<>1 OR NEW.kind<>'ACTIVE_MEASUREMENT_CAPTURE' OR target.role<>'PARTICIPANT' OR target."sportAuthorityMode"<>'SCOPED' OR NOT target."isActive" OR target."emailVerifiedAt" IS NULL OR target."customRoleId" IS NOT NULL OR insp.kind IS DISTINCT FROM 'ACTIVE_INSPECTION_CREATE'::"RegionalJudgeInspectionAuthorityKind" OR target."regionalReadAuthorityRevision" IS DISTINCT FROM insp."calendarOperationId" OR (NEW."inspectionOperationId",NEW."inspectionReceiptDigest",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision") IS DISTINCT FROM (insp."operationId",insp."receiptDigest",insp."countryCode",insp."seriesCode",insp."stageId",insp."draftRevision") THEN RAISE EXCEPTION 'invalid initial measurement authority' USING ERRCODE='23514'; END IF;
 ELSIF previous.kind<>'ACTIVE_MEASUREMENT_CAPTURE' OR NEW.generation<>2 OR NEW.kind<>'REVOKED_MEASUREMENT_CAPTURE' OR NEW."previousOperationId" IS DISTINCT FROM previous."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM previous."receiptDigest" OR NEW."createdAt"<previous."createdAt" OR (NEW."inspectionOperationId",NEW."inspectionReceiptDigest",NEW."countryCode",NEW."seriesCode",NEW."stageId",NEW."draftRevision",NEW."policyDigest",NEW."activationReleaseSha") IS DISTINCT FROM (previous."inspectionOperationId",previous."inspectionReceiptDigest",previous."countryCode",previous."seriesCode",previous."stageId",previous."draftRevision",previous."policyDigest",previous."activationReleaseSha") THEN RAISE EXCEPTION 'invalid terminal measurement authority' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "RegionalJudgeMeasurementAuthority_append" BEFORE INSERT ON "RegionalJudgeMeasurementAuthority" FOR EACH ROW EXECUTE FUNCTION usd_regional_judge_measurement_append();
CREATE TABLE "RegionalJudgeMeasurementCandidate" (
 "operationId" UUID PRIMARY KEY, "authorityOperationId" UUID NOT NULL, "authorityReceiptDigest" CHAR(64) NOT NULL,
 "actorId" TEXT NOT NULL, "subjectUserId" TEXT NOT NULL, "participantId" TEXT NOT NULL,
 "registrationId" TEXT NOT NULL, "registrationClassId" TEXT NOT NULL UNIQUE, "classId" TEXT NOT NULL, "numberId" TEXT NOT NULL,
 "inspectionId" TEXT NOT NULL, "inspectionOperationId" UUID NOT NULL, "stageId" TEXT NOT NULL, "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL,
 value DECIMAL(10,3) NOT NULL, unit "ResultUnit" NOT NULL, "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_registrationClassId_fkey" FOREIGN KEY ("registrationClassId") REFERENCES "RegistrationClass"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "RegionalJudgeMeasurementCandidate_fields" CHECK (value>=0 AND unit IN ('DB','MPS') AND "actorId"<>"subjectUserId" AND "countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "authorityReceiptDigest" ~ '^[a-f0-9]{64}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$')
);
CREATE INDEX "RegionalJudgeMeasurementCandidate_actorId_idx" ON "RegionalJudgeMeasurementCandidate"("actorId");
CREATE INDEX "RegionalJudgeMeasurementCandidate_subjectUserId_idx" ON "RegionalJudgeMeasurementCandidate"("subjectUserId");
CREATE INDEX "RegionalJudgeMeasurementCandidate_registrationId_idx" ON "RegionalJudgeMeasurementCandidate"("registrationId");
CREATE INDEX "RegionalJudgeMeasurementCandidate_inspectionId_idx" ON "RegionalJudgeMeasurementCandidate"("inspectionId");
CREATE FUNCTION usd_measurement_candidate_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE erase_kind TEXT:=current_setting('usd.regional_measurement_erase_kind',true); erase_id TEXT:=current_setting('usd.regional_measurement_erase_id',true);
BEGIN
 IF TG_OP='DELETE' AND ((erase_kind='user' AND erase_id IN (OLD."actorId",OLD."subjectUserId")) OR (erase_kind='participant' AND erase_id=OLD."participantId") OR (erase_kind='stage' AND erase_id=OLD."stageId")) THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'measurement candidate immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "RegionalJudgeMeasurementCandidate_immutable" BEFORE UPDATE OR DELETE ON "RegionalJudgeMeasurementCandidate" FOR EACH ROW EXECUTE FUNCTION usd_measurement_candidate_immutable();
CREATE TRIGGER "RegionalJudgeMeasurementCandidate_no_truncate" BEFORE TRUNCATE ON "RegionalJudgeMeasurementCandidate" FOR EACH STATEMENT EXECUTE FUNCTION usd_measurement_candidate_immutable();
CREATE FUNCTION usd_measurement_candidate_initial() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementAuthority" a JOIN "RegionalJudgeInspectionAuthority" i ON i."operationId"=a."inspectionOperationId" AND i."receiptDigest"=a."inspectionReceiptDigest" JOIN "User" u ON u.id=a."userId" WHERE a."operationId"=NEW."authorityOperationId" AND a."receiptDigest"=NEW."authorityReceiptDigest" AND a."userId"=NEW."actorId" AND a.kind='ACTIVE_MEASUREMENT_CAPTURE' AND (a."stageId",a."countryCode",a."seriesCode")=(NEW."stageId",NEW."countryCode",NEW."seriesCode") AND i.kind='ACTIVE_INSPECTION_CREATE' AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u."regionalReadAuthorityRevision"=i."calendarOperationId" AND NOT EXISTS(SELECT 1 FROM "RegionalJudgeMeasurementAuthority" n WHERE n."userId"=u.id AND n.generation>a.generation) AND NOT EXISTS(SELECT 1 FROM "RegionalJudgeInspectionAuthority" n WHERE n."userId"=u.id AND n.generation>i.generation)) THEN RAISE EXCEPTION 'measurement authority invalid' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM "Registration" r JOIN "Stage" st ON st.id=r."stageId" JOIN "Season" se ON se.id=st."seasonId" JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" JOIN "RegistrationClass" rc ON rc."registrationId"=r.id JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."stageId"=st.id AND rn."registrationId"=r.id JOIN "Class" cl ON cl.id=rc."classId" JOIN "Direction" d ON d.id=cl."directionId" JOIN "StageClass" sc ON sc."stageId"=st.id AND sc."classId"=cl.id JOIN "Inspection" i ON i."registrationId"=r.id JOIN "User" u ON u."participantId"=r."participantId" WHERE r.id=NEW."registrationId" AND r."participantId"=NEW."participantId" AND u.id=NEW."subjectUserId" AND rc.id=NEW."registrationClassId" AND cl.id=NEW."classId" AND rn.id=NEW."numberId" AND cl.unit=NEW.unit AND cl."isActive" AND d."isActive" AND sc."isActive" AND st.id=NEW."stageId" AND st."hostCountryCode"=NEW."countryCode" AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND se.status='ACTIVE' AND se."isActive" AND st.status='PUBLISHED' AND NOT st."isDeleted" AND st."resultsPublishedAt" IS NULL AND r.status='ACTIVE' AND r."participantStageInspectionId" IS NULL AND i.id=NEW."inspectionId" AND i.status='PASSED' AND i."createdByUserId"=NEW."actorId" AND i."checkedByUserId"=NEW."actorId" AND EXISTS(SELECT 1 FROM "AuditLog" a WHERE a.action='REGIONAL_JUDGE_VEHICLE_INSPECTION_CREATED' AND a."userId"=NEW."actorId" AND a."entityId"=i.id AND a.metadata->>'operationId'=NEW."inspectionOperationId"::text) AND NOT EXISTS(SELECT 1 FROM "Result" score WHERE score."registrationClassId"=rc.id)) THEN RAISE EXCEPTION 'measurement target invalid' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "RegionalJudgeMeasurementCandidate_initial" BEFORE INSERT ON "RegionalJudgeMeasurementCandidate" FOR EACH ROW EXECUTE FUNCTION usd_measurement_candidate_initial();
