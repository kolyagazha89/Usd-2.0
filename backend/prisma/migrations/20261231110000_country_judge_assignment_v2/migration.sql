-- Expand-only V2 judge roster and calendar assignments. No backfill,
-- activation, V1 receipt reinterpretation, global role or operational grant.
CREATE TABLE "CountryJudgeAssignmentOperation" (
 "operationId" UUID PRIMARY KEY, "assignmentId" UUID NOT NULL, "userId" TEXT NOT NULL, "actorId" TEXT,
 "actorKind" VARCHAR(8) NOT NULL, generation INTEGER NOT NULL, kind VARCHAR(32) NOT NULL,
 "previousOperationId" UUID, "previousReceiptDigest" CHAR(64),
 "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL, "seasonId" TEXT, "stageId" TEXT,
 "partnerGrantOperationId" UUID, "partnerGrantReceiptDigest" CHAR(64),
 "policyDigest" CHAR(64) NOT NULL, "activationReleaseSha" CHAR(40) NOT NULL,
 "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL,
 "revokedSessionCount" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "CountryJudgeAssignmentOperation_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "CountryJudgeAssignmentOperation_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryJudgeAssignmentOperation_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')
   AND (("stageId" IS NULL AND "seasonId" IS NULL) OR ("stageId" IS NOT NULL AND "seasonId" IS NOT NULL AND "stageId" ~ '^[A-Za-z0-9_-]{1,128}$' AND "seasonId" ~ '^[A-Za-z0-9_-]{1,128}$'))),
 CONSTRAINT "CountryJudgeAssignmentOperation_generation_check" CHECK (generation BETWEEN 1 AND 256 AND
  ((generation=1 AND kind='ACTIVE_JUDGE_CALENDAR' AND "assignmentId"="operationId" AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL)
   OR (generation>1 AND kind IN ('ACTIVE_JUDGE_CALENDAR','REVOKED_JUDGE_CALENDAR') AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId"))
  AND (kind<>'ACTIVE_JUDGE_CALENDAR' OR generation<256)),
 CONSTRAINT "CountryJudgeAssignmentOperation_actor_check" CHECK (("actorId" IS NULL OR "actorId"<>"userId") AND
  (("actorKind"='PARTNER' AND "partnerGrantOperationId" IS NOT NULL AND "partnerGrantReceiptDigest" IS NOT NULL AND "partnerGrantReceiptDigest" ~ '^[a-f0-9]{64}$') OR
   ("actorKind"='CENTRAL' AND kind='REVOKED_JUDGE_CALENDAR' AND "partnerGrantOperationId" IS NULL AND "partnerGrantReceiptDigest" IS NULL))),
 CONSTRAINT "CountryJudgeAssignmentOperation_digest_check" CHECK ("policyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$'
  AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
 CONSTRAINT "CountryJudgeAssignmentOperation_count_check" CHECK ("revokedSessionCount">=0 AND isfinite("createdAt"))
);
CREATE UNIQUE INDEX "CountryJudgeAssignmentOperation_assignment_generation_key" ON "CountryJudgeAssignmentOperation"("assignmentId",generation);
-- Country-wide NULL stage and season is one exact assignment, not a wildcard
-- key. Independent stage/country assignments may coexist.
CREATE UNIQUE INDEX "CountryJudgeAssignmentOperation_initial_scope_key" ON "CountryJudgeAssignmentOperation"("userId","seriesCode","seasonId","stageId") NULLS NOT DISTINCT WHERE generation=1;
CREATE INDEX "CountryJudgeAssignmentOperation_user_scope_idx" ON "CountryJudgeAssignmentOperation"("userId","seriesCode","assignmentId",generation);
CREATE INDEX "CountryJudgeAssignmentOperation_country_scope_idx" ON "CountryJudgeAssignmentOperation"("countryCode","seriesCode","assignmentId",generation);
CREATE INDEX "CountryJudgeAssignmentOperation_actor_idx" ON "CountryJudgeAssignmentOperation"("actorId");

CREATE FUNCTION usd_country_judge_assignment_v2_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'judge assignment receipts cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL
  AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.country_judge_assignment_v2_erase_user',true)=OLD."actorId"
  AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.country_judge_assignment_v2_erase_user',true)=OLD."userId"
  AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'judge assignment receipts are append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "CountryJudgeAssignmentOperation_immutable" BEFORE UPDATE OR DELETE ON "CountryJudgeAssignmentOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_judge_assignment_v2_immutable();
CREATE TRIGGER "CountryJudgeAssignmentOperation_no_truncate" BEFORE TRUNCATE ON "CountryJudgeAssignmentOperation" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_judge_assignment_v2_immutable();

CREATE FUNCTION usd_country_judge_assignment_v2_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "CountryJudgeAssignmentOperation"%ROWTYPE; subject "User"%ROWTYPE; actor "User"%ROWTYPE; authority "CountryPartnerAdminAuthority"%ROWTYPE;
BEGIN
 SELECT * INTO subject FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO actor FROM "User" WHERE id=NEW."actorId" FOR SHARE;
 IF subject.id IS NULL OR actor.id IS NULL OR NOT actor."isActive" OR actor."emailVerifiedAt" IS NULL OR actor."customRoleId" IS NOT NULL THEN
  RAISE EXCEPTION 'invalid judge assignment actor or subject' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM "RefreshSession" WHERE "userId"=subject.id AND "revokedAt" IS NULL) THEN
  RAISE EXCEPTION 'judge assignment requires session revocation' USING ERRCODE='23514';
 END IF;
 IF NEW."actorKind"='PARTNER' THEN
  SELECT * INTO authority FROM "CountryPartnerAdminAuthority" WHERE "userId"=actor.id ORDER BY generation DESC LIMIT 1;
  IF actor.role<>'PARTICIPANT' OR actor."sportAuthorityMode"<>'SCOPED' OR authority.kind IS DISTINCT FROM 'ACTIVE_COUNTRY_ADMIN'
   OR (authority."operationId",authority."receiptDigest",authority."countryCode",authority."seriesCode") IS DISTINCT FROM (NEW."partnerGrantOperationId",NEW."partnerGrantReceiptDigest",NEW."countryCode",NEW."seriesCode")
   OR actor."regionalReadAuthorityRevision" IS DISTINCT FROM authority."calendarOperationId"
   OR NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr WHERE cr."userId"=actor.id AND cr."operationId"=authority."calendarOperationId" AND cr."receiptDigest"=authority."calendarReceiptDigest" AND cr.kind='ACTIVE_READ_ONLY' AND cr.role='PARTNER' AND cr."stageId" IS NULL AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" later WHERE later."userId"=actor.id AND later.generation>cr.generation))
   OR NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=actor.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."countryCode",d."seriesCode")=(authority."draftRevision",authority."countryCode",authority."seriesCode"))
   OR NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=authority."calendarOperationId" AND h."userId"=actor.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=actor.id AND later.generation>h.generation))
   OR EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=actor.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=actor.id) THEN
   RAISE EXCEPTION 'invalid current country partner judge assignment authority' USING ERRCODE='23514';
  END IF;
 ELSE
  IF actor.role<>'ADMIN' OR actor."sportAuthorityMode"<>'LEGACY_RU' OR NEW.kind<>'REVOKED_JUDGE_CALENDAR' THEN
   RAISE EXCEPTION 'central actor can only revoke judge assignment' USING ERRCODE='23514';
  END IF;
 END IF;
 SELECT * INTO prior FROM "CountryJudgeAssignmentOperation" WHERE "assignmentId"=NEW."assignmentId" ORDER BY generation DESC LIMIT 1;
 IF prior."operationId" IS NULL THEN
  IF NEW.generation<>1 OR NEW.kind<>'ACTIVE_JUDGE_CALENDAR' THEN RAISE EXCEPTION 'invalid initial assignment' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.generation<>prior.generation+1 OR NEW.kind=prior.kind OR NEW."previousOperationId" IS DISTINCT FROM prior."operationId"
   OR NEW."previousReceiptDigest" IS DISTINCT FROM prior."receiptDigest" OR NEW."createdAt"<=prior."createdAt"
   OR (NEW."userId",NEW."countryCode",NEW."seriesCode",NEW."seasonId",NEW."stageId") IS DISTINCT FROM (prior."userId",prior."countryCode",prior."seriesCode",prior."seasonId",prior."stageId") THEN
   RAISE EXCEPTION 'invalid judge assignment succession' USING ERRCODE='23514';
  END IF;
 END IF;
 IF NEW.kind='ACTIVE_JUDGE_CALENDAR' THEN
  IF subject.role<>'PARTICIPANT' OR subject."sportAuthorityMode"<>'SCOPED' OR subject."customRoleId" IS NOT NULL OR NOT subject."isActive" OR subject."emailVerifiedAt" IS NULL OR subject."regionalReadAuthorityRevision" IS NOT NULL
   OR EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=subject.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=subject.id)
   OR EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" WHERE "userId"=subject.id) OR EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" WHERE "userId"=subject.id)
   OR EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" WHERE "userId"=subject.id) OR EXISTS(SELECT 1 FROM "RegionalJudgeInspectionAuthority" WHERE "userId"=subject.id)
   OR EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" WHERE "userId"=subject.id) OR EXISTS(SELECT 1 FROM "PartnerEventDraftAuthority" WHERE "userId"=subject.id) THEN
   RAISE EXCEPTION 'judge assignment cannot coexist with V1 or global role history' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code WHERE c.code=NEW."countryCode" AND c."isEnabled" AND s.code=NEW."seriesCode" AND s."isEnabled" AND s.kind='NATIONAL' FOR SHARE OF c,s;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid active national judge registry' USING ERRCODE='23514'; END IF;
  IF NEW."stageId" IS NOT NULL THEN
   PERFORM 1 FROM "Stage" st JOIN "Season" se ON se.id=st."seasonId" WHERE st.id=NEW."stageId" AND se.id=NEW."seasonId" AND st."hostCountryCode"=NEW."countryCode" AND se."seriesCode"=NEW."seriesCode" AND se.status='ACTIVE' AND se."isActive" AND NOT st."isDeleted" AND st.status IN ('DRAFT','PUBLISHED') FOR SHARE OF st,se;
   IF NOT FOUND THEN RAISE EXCEPTION 'invalid active national judge stage' USING ERRCODE='23514'; END IF;
  END IF;
 ELSE
  IF (NEW."activationReleaseSha",NEW."policyDigest") IS DISTINCT FROM (prior."activationReleaseSha",prior."policyDigest") THEN
   RAISE EXCEPTION 'judge revocation changed historical policy' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryJudgeAssignmentOperation_append" BEFORE INSERT ON "CountryJudgeAssignmentOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_judge_assignment_v2_append();

-- Existing V1 draft APIs keep their historical role/digest semantics. A V2
-- scoped judge must never accidentally be prepared as a V1 partner/judge.
CREATE FUNCTION usd_country_judge_assignment_v2_no_v1_draft() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 IF EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" WHERE "userId"=NEW."userId") THEN
  RAISE EXCEPTION 'V2 judge requires its own regional assignment lifecycle' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryJudgeAssignmentOperation_no_v1_draft" BEFORE INSERT OR UPDATE ON "RegionalStaffAssignmentDraft" FOR EACH ROW EXECUTE FUNCTION usd_country_judge_assignment_v2_no_v1_draft();
