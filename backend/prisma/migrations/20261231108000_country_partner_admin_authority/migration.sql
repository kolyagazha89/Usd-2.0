-- Independent, explicitly granted country-partner administrator authority.
-- Do not reinterpret the historic calendar/proposal-only authorities.
-- No activation, backfill, role promotion, country enablement or publication.
CREATE TABLE "CountryPartnerAdminAuthority" (
 "operationId" UUID PRIMARY KEY, "userId" TEXT NOT NULL, "actorId" TEXT,
 generation INTEGER NOT NULL, kind VARCHAR(32) NOT NULL,
 "previousOperationId" UUID, "previousReceiptDigest" CHAR(64),
 "calendarOperationId" UUID NOT NULL, "calendarReceiptDigest" CHAR(64) NOT NULL,
 "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL, "draftRevision" UUID NOT NULL,
 "policyDigest" CHAR(64) NOT NULL, "activationReleaseSha" CHAR(40) NOT NULL,
 "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL,
 "revokedSessionCount" INTEGER NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "CountryPartnerAdminAuthority_user_fkey" FOREIGN KEY ("userId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerAdminAuthority_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerAdminAuthority_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CONSTRAINT "CountryPartnerAdminAuthority_generation_check" CHECK (generation BETWEEN 1 AND 256 AND
  ((generation=1 AND kind='ACTIVE_COUNTRY_ADMIN' AND "previousOperationId" IS NULL AND "previousReceiptDigest" IS NULL) OR
   (generation>1 AND kind IN ('ACTIVE_COUNTRY_ADMIN','REVOKED_COUNTRY_ADMIN') AND "previousOperationId" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND "previousOperationId"<>"operationId"))),
 CONSTRAINT "CountryPartnerAdminAuthority_digest_check" CHECK ("calendarReceiptDigest" ~ '^[a-f0-9]{64}$' AND "policyDigest" ~ '^[a-f0-9]{64}$' AND "activationReleaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
 CONSTRAINT "CountryPartnerAdminAuthority_actor_check" CHECK ("actorId" IS NULL OR "actorId"<>"userId"),
 CONSTRAINT "CountryPartnerAdminAuthority_count_check" CHECK ("revokedSessionCount">=0 AND isfinite("createdAt"))
);
CREATE UNIQUE INDEX "CountryPartnerAdminAuthority_userId_generation_key" ON "CountryPartnerAdminAuthority"("userId",generation);
CREATE INDEX "CountryPartnerAdminAuthority_actorId_idx" ON "CountryPartnerAdminAuthority"("actorId");

-- Durable, country-scoped real Stage command lineage, independent of the
-- general-purpose audit log and resilient to actor erasure. No FK to an
-- authority receipt: that receipt must remain erasable with the subject.
CREATE TABLE "CountryPartnerStageOperation" (
 "operationId" UUID PRIMARY KEY, "stageId" TEXT NOT NULL, "actorId" TEXT, "grantOperationId" UUID NOT NULL,
 "grantReceiptDigest" CHAR(64) NOT NULL, "seasonId" TEXT NOT NULL, "countryCode" VARCHAR(2) NOT NULL,
 "seriesCode" VARCHAR(32) NOT NULL, "stageNumber" INTEGER NOT NULL,
 generation INTEGER NOT NULL, kind VARCHAR(8) NOT NULL,
 "previousRevision" TIMESTAMPTZ(3), "previousReceiptDigest" CHAR(64), revision TIMESTAMPTZ(3) NOT NULL,
 name VARCHAR(160) NOT NULL, city VARCHAR(120), "calendarDate" DATE NOT NULL,
 "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL,
 CONSTRAINT "CountryPartnerStageOperation_stage_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT "CountryPartnerStageOperation_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageOperation_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "stageNumber" BETWEEN 1 AND 999),
 CONSTRAINT "CountryPartnerStageOperation_generation_check" CHECK (generation BETWEEN 1 AND 256 AND
 ((generation=1 AND kind='CREATE' AND "previousRevision" IS NULL AND "previousReceiptDigest" IS NULL) OR
 (generation>1 AND kind='EDIT' AND "previousRevision" IS NOT NULL AND "previousReceiptDigest" IS NOT NULL AND revision>"previousRevision"))),
 CONSTRAINT "CountryPartnerStageOperation_digest_check" CHECK ("grantReceiptDigest" ~ '^[a-f0-9]{64}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND ("previousReceiptDigest" IS NULL OR "previousReceiptDigest" ~ '^[a-f0-9]{64}$')),
 CONSTRAINT "CountryPartnerStageOperation_fields_check" CHECK (length(btrim(name))>0 AND (city IS NULL OR length(btrim(city))>0) AND "calendarDate">='2000-01-01'::date AND "calendarDate"<'3001-01-01'::date AND isfinite(revision))
);
CREATE UNIQUE INDEX "CountryPartnerStageOperation_stageId_generation_key" ON "CountryPartnerStageOperation"("stageId",generation);
CREATE INDEX "CountryPartnerStageOperation_actorId_idx" ON "CountryPartnerStageOperation"("actorId");

CREATE FUNCTION usd_country_partner_admin_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'country partner admin authority cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.country_partner_admin_erase_user',true)=OLD."actorId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.country_partner_admin_erase_user',true)=OLD."userId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."userId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'country partner admin authority is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "CountryPartnerAdminAuthority_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerAdminAuthority" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_admin_immutable();
CREATE TRIGGER "CountryPartnerAdminAuthority_no_truncate" BEFORE TRUNCATE ON "CountryPartnerAdminAuthority" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_admin_immutable();

CREATE FUNCTION usd_country_partner_admin_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior "CountryPartnerAdminAuthority"%ROWTYPE; u "User"%ROWTYPE; cal "RegionalStaffReadAuthority"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."userId" FOR NO KEY UPDATE;
 SELECT * INTO prior FROM "CountryPartnerAdminAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
 IF NEW."actorId" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" a WHERE a.id=NEW."actorId" AND a.role='ADMIN' AND a."sportAuthorityMode"='LEGACY_RU' AND a."customRoleId" IS NULL AND a."isActive" AND a."emailVerifiedAt" IS NOT NULL) THEN RAISE EXCEPTION 'country partner assignment requires current central actor' USING ERRCODE='23514'; END IF;
 IF prior."operationId" IS NULL THEN
  IF NEW.generation<>1 OR NEW.kind<>'ACTIVE_COUNTRY_ADMIN' THEN RAISE EXCEPTION 'invalid initial country partner assignment' USING ERRCODE='23514'; END IF;
 ELSIF NEW.kind=prior.kind OR NEW.generation<>prior.generation+1 OR NEW."previousOperationId" IS DISTINCT FROM prior."operationId" OR NEW."previousReceiptDigest" IS DISTINCT FROM prior."receiptDigest" OR NEW."createdAt"<=prior."createdAt" THEN
  RAISE EXCEPTION 'invalid country partner assignment succession' USING ERRCODE='23514';
 END IF;
 IF NEW.kind='ACTIVE_COUNTRY_ADMIN' THEN
  SELECT * INTO cal FROM "RegionalStaffReadAuthority" WHERE "userId"=NEW."userId" ORDER BY generation DESC LIMIT 1;
  IF u.role IS DISTINCT FROM 'PARTICIPANT'::"UserRole" OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM NEW."calendarOperationId" OR cal.kind IS DISTINCT FROM 'ACTIVE_READ_ONLY'::"RegionalStaffReadAuthorityKind" OR cal.role IS DISTINCT FROM 'PARTNER'::"RegionalStaffDraftRole" OR cal."stageId" IS NOT NULL OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."draftRevision",NEW."seriesCode",NEW."countryCode") IS DISTINCT FROM (cal."operationId",cal."receiptDigest",cal."draftRevision",cal."seriesCode",cal."countryCode") OR
  NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(NEW."draftRevision",NEW."seriesCode",NEW."countryCode")) OR
  NOT EXISTS(SELECT 1 FROM "Country" c JOIN "CompetitionSeries" s ON s."countryCode"=c.code WHERE c.code=NEW."countryCode" AND c."isEnabled" AND s.code=NEW."seriesCode" AND s."isEnabled" AND s.kind='NATIONAL') OR
  EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) THEN RAISE EXCEPTION 'invalid country partner assignment scope' USING ERRCODE='23514'; END IF;
 ELSE
  IF prior."operationId" IS NULL OR (NEW."calendarOperationId",NEW."calendarReceiptDigest",NEW."draftRevision",NEW."seriesCode",NEW."countryCode",NEW."policyDigest",NEW."activationReleaseSha") IS DISTINCT FROM (prior."calendarOperationId",prior."calendarReceiptDigest",prior."draftRevision",prior."seriesCode",prior."countryCode",prior."policyDigest",prior."activationReleaseSha") THEN RAISE EXCEPTION 'invalid country partner revocation' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerAdminAuthority_append" BEFORE INSERT ON "CountryPartnerAdminAuthority" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_admin_append();

CREATE FUNCTION usd_country_partner_stage_op_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'country partner stage commands cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."actorId" IS NOT NULL AND NEW."actorId" IS NULL AND (to_jsonb(OLD)-'actorId')=(to_jsonb(NEW)-'actorId') AND current_setting('usd.country_partner_admin_erase_user',true)=OLD."actorId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."actorId") THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'country partner stage command is append-only' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "CountryPartnerStageOperation_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerStageOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_op_immutable();
CREATE TRIGGER "CountryPartnerStageOperation_no_truncate" BEFORE TRUNCATE ON "CountryPartnerStageOperation" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_stage_op_immutable();

CREATE FUNCTION usd_country_partner_stage_op_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE grant_row "CountryPartnerAdminAuthority"%ROWTYPE; prior "CountryPartnerStageOperation"%ROWTYPE; stage_row "Stage"%ROWTYPE; u "User"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."actorId" FOR SHARE;
 SELECT * INTO grant_row FROM "CountryPartnerAdminAuthority" WHERE "userId"=NEW."actorId" ORDER BY generation DESC LIMIT 1;
 IF NEW."actorId" IS NULL OR grant_row.kind IS DISTINCT FROM 'ACTIVE_COUNTRY_ADMIN' OR grant_row."operationId" IS DISTINCT FROM NEW."grantOperationId" OR grant_row."receiptDigest" IS DISTINCT FROM NEW."grantReceiptDigest" OR (grant_row."seriesCode",grant_row."countryCode") IS DISTINCT FROM (NEW."seriesCode",NEW."countryCode") OR u.role IS DISTINCT FROM 'PARTICIPANT'::"UserRole" OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM grant_row."calendarOperationId" OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=grant_row."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=grant_row."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" t WHERE t."userId"=u.id AND t.generation>cal.generation)) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(grant_row."draftRevision",grant_row."seriesCode",grant_row."countryCode")) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=grant_row."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR
 EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) OR
 NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.year=EXTRACT(YEAR FROM NEW."calendarDate") AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" AND cs."isEnabled" AND c."isEnabled") THEN RAISE EXCEPTION 'country partner command lacks exact current capability' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM "CountryPartnerStageOperation" WHERE "stageId"=NEW."stageId" ORDER BY generation DESC LIMIT 1;
 SELECT * INTO stage_row FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 IF NEW.kind='CREATE' THEN
  IF prior."operationId" IS NOT NULL OR stage_row.id IS NOT NULL THEN RAISE EXCEPTION 'country partner stage already exists' USING ERRCODE='23514'; END IF;
 ELSIF prior."operationId" IS NULL OR stage_row.id IS NULL OR
  (prior."stageId",prior."seasonId",prior."seriesCode",prior."countryCode",prior."stageNumber",prior.revision,prior."receiptDigest",prior.generation+1) IS DISTINCT FROM (NEW."stageId",NEW."seasonId",NEW."seriesCode",NEW."countryCode",NEW."stageNumber",NEW."previousRevision",NEW."previousReceiptDigest",NEW.generation) OR
  (stage_row."seasonId",stage_row."hostCountryCode",stage_row."stageNumber",stage_row."updatedAt",stage_row.name,stage_row.city,stage_row.date) IS DISTINCT FROM (prior."seasonId",prior."countryCode",prior."stageNumber",prior.revision,prior.name,prior.city,prior."calendarDate"::timestamp+interval '12 hours') OR
  stage_row.status<>'DRAFT' OR stage_row."isDeleted" OR stage_row."registrationOpen" OR stage_row."registrationStartsAt" IS NOT NULL OR stage_row."registrationEndsAt" IS NOT NULL OR stage_row."resultsPublishedAt" IS NOT NULL OR stage_row."eventTimeZone" IS NOT NULL OR stage_row."startsAt" IS NOT NULL OR stage_row."startTimeMsk" IS NOT NULL THEN
  RAISE EXCEPTION 'country partner stage revision conflict' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageOperation_append" BEFORE INSERT ON "CountryPartnerStageOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_op_append();
CREATE FUNCTION usd_country_partner_stage_op_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" s WHERE s.id=NEW."stageId" AND (s."seasonId",s."hostCountryCode",s."stageNumber",s."updatedAt",s.name,s.city,s.date) IS NOT DISTINCT FROM (NEW."seasonId",NEW."countryCode",NEW."stageNumber",NEW.revision,NEW.name,NEW.city,NEW."calendarDate"::timestamp+interval '12 hours') AND s.status='DRAFT' AND NOT s."isDeleted" AND NOT s."registrationOpen" AND s."registrationStartsAt" IS NULL AND s."registrationEndsAt" IS NULL AND s."resultsPublishedAt" IS NULL AND s."eventTimeZone" IS NULL AND s."startsAt" IS NULL AND s."startTimeMsk" IS NULL) THEN
  RAISE EXCEPTION 'unconsumed country partner stage command' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryPartnerStageOperation_completed" AFTER INSERT ON "CountryPartnerStageOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_op_completed();
