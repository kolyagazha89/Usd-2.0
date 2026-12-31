-- Terminal calendar-only cancellation. Preserve published and cancelled
-- history; never recycle the stage number or revert an event to DRAFT.
-- This migration composes the prior V2 judge assignment ledger. Refuse an
-- incomplete or out-of-order schema rather than silently dropping the history check.
DO $$ BEGIN
 IF to_regclass('public."CountryJudgeAssignmentOperation"') IS NULL THEN
  RAISE EXCEPTION 'country judge assignment V2 migration required before calendar withdrawal' USING ERRCODE='23514';
 END IF;
END; $$;
CREATE INDEX "CountryJudgeAssignmentOperation_stageId_history_idx" ON "CountryJudgeAssignmentOperation"("stageId") WHERE "stageId" IS NOT NULL;
CREATE TABLE "CountryPartnerStageCalendarWithdrawal" (
 "operationId" UUID PRIMARY KEY, "stageId" TEXT NOT NULL, "actorId" TEXT,
 "grantOperationId" UUID NOT NULL, "grantReceiptDigest" CHAR(64) NOT NULL,
 "seasonId" TEXT NOT NULL, "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL, "stageNumber" INTEGER NOT NULL,
 "publicationOperationId" UUID NOT NULL, "publicationReceiptDigest" CHAR(64) NOT NULL,
 "previousRevision" TIMESTAMPTZ(3) NOT NULL, revision TIMESTAMPTZ(3) NOT NULL,
 reason VARCHAR(240) NOT NULL, "releaseSha" CHAR(40) NOT NULL, "requestDigest" CHAR(64) NOT NULL, "receiptDigest" CHAR(64) NOT NULL,
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_stage_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_pub_fkey" FOREIGN KEY ("publicationOperationId") REFERENCES "CountryPartnerStageCalendarPublication"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT') AND "stageNumber" BETWEEN 1 AND 999),
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_digest_check" CHECK ("grantReceiptDigest" ~ '^[a-f0-9]{64}$' AND "publicationReceiptDigest" ~ '^[a-f0-9]{64}$' AND "releaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$'),
 CONSTRAINT "CountryPartnerStageCalendarWithdrawal_fields_check" CHECK (length(btrim(reason))>0 AND isfinite(revision) AND isfinite("previousRevision") AND revision>"previousRevision")
);
CREATE UNIQUE INDEX "CountryPartnerStageCalendarWithdrawal_stageId_key" ON "CountryPartnerStageCalendarWithdrawal"("stageId");
CREATE UNIQUE INDEX "CountryPartnerStageCalendarWithdrawal_pubOperation_key" ON "CountryPartnerStageCalendarWithdrawal"("publicationOperationId");
CREATE INDEX "CountryPartnerStageCalendarWithdrawal_actorId_idx" ON "CountryPartnerStageCalendarWithdrawal"("actorId");
CREATE TRIGGER "CountryPartnerStageCalendarWithdrawal_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerStageCalendarWithdrawal" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryPartnerStageCalendarWithdrawal_no_truncate" BEFORE TRUNCATE ON "CountryPartnerStageCalendarWithdrawal" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_calendar_immutable();

CREATE FUNCTION usd_country_partner_calendar_withdraw_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a "CountryPartnerAdminAuthority"%ROWTYPE; u "User"%ROWTYPE; publication "CountryPartnerStageCalendarPublication"%ROWTYPE; st "Stage"%ROWTYPE;
BEGIN
 SELECT * INTO u FROM "User" WHERE id=NEW."actorId" FOR SHARE;
 SELECT * INTO a FROM "CountryPartnerAdminAuthority" WHERE "userId"=NEW."actorId" ORDER BY generation DESC LIMIT 1;
 IF NEW."actorId" IS NULL OR a.kind IS DISTINCT FROM 'ACTIVE_COUNTRY_ADMIN' OR a."operationId" IS DISTINCT FROM NEW."grantOperationId" OR a."receiptDigest" IS DISTINCT FROM NEW."grantReceiptDigest" OR (a."seriesCode",a."countryCode") IS DISTINCT FROM (NEW."seriesCode",NEW."countryCode") OR u.role IS DISTINCT FROM 'PARTICIPANT'::"UserRole" OR u."sportAuthorityMode"<>'SCOPED' OR u."customRoleId" IS NOT NULL OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."regionalReadAuthorityRevision" IS DISTINCT FROM a."calendarOperationId" OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cal WHERE cal."operationId"=a."calendarOperationId" AND cal."userId"=u.id AND cal.kind='ACTIVE_READ_ONLY' AND cal.role='PARTNER' AND cal."stageId" IS NULL AND cal."receiptDigest"=a."calendarReceiptDigest" AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" terminal WHERE terminal."userId"=u.id AND terminal.generation>cal.generation)) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."seriesCode",d."countryCode")=(a."draftRevision",a."seriesCode",a."countryCode")) OR
 NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=a."calendarOperationId" AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" later WHERE later."userId"=u.id AND later.generation>h.generation)) OR
 EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) OR
 NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode" AND cs."isEnabled" AND c."isEnabled") THEN RAISE EXCEPTION 'country calendar withdrawal lacks current authority' USING ERRCODE='23514'; END IF;
 SELECT * INTO publication FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=NEW."stageId";
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 IF publication."operationId" IS DISTINCT FROM NEW."publicationOperationId" OR publication."receiptDigest" IS DISTINCT FROM NEW."publicationReceiptDigest" OR
 (publication."seasonId",publication."countryCode",publication."seriesCode",publication."stageNumber",publication.revision) IS DISTINCT FROM (NEW."seasonId",NEW."countryCode",NEW."seriesCode",NEW."stageNumber",NEW."previousRevision") OR st.id IS NULL OR
 (st."seasonId",st."hostCountryCode",st."stageNumber",st."updatedAt",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS DISTINCT FROM (publication."seasonId",publication."countryCode",publication."stageNumber",publication.revision,publication.name,publication.city,publication."calendarDate"::timestamp+interval '12 hours',publication."timeZone",publication."startsAt") OR
 st.status<>'PUBLISHED' OR st."isDeleted" OR st."registrationOpen" OR st."registrationStartsAt" IS NOT NULL OR st."registrationEndsAt" IS NOT NULL OR st."resultsPublishedAt" IS NOT NULL OR st."startTimeMsk" IS NOT NULL OR st."rulesSnapshot" IS NOT NULL OR st."criticalNoticeBaseline" IS NOT NULL OR st."criticalNoticeRevision"<>0 OR st."criticalNoticeState"<>'IDLE' OR st."criticalNoticeSentAt" IS NOT NULL OR st."legacyId" IS NOT NULL OR st.description IS NOT NULL OR st.venue IS NOT NULL OR st.address IS NOT NULL OR st.latitude IS NOT NULL OR st.longitude IS NOT NULL OR
 EXISTS(SELECT 1 FROM "StageClass" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "Registration" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "StageMetadata" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "SeasonActiveFinal" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "RegistrationNumber" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "ParticipantStageInspection" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "Record" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "ImportJob" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "Disqualification" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "EntryFeeParticipationCycle" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "StageEntryFeeTariffVersion" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "StageEntryFeeTariffCurrent" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "EntryFeeTariffOperation" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "VenueSyncAuthorization" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "MarketOfflineBatch" x WHERE x."stageId"=st.id) OR
 EXISTS(SELECT 1 FROM "MarketOrder" x WHERE x."receivingStageId"=st.id) OR EXISTS(SELECT 1 FROM "MarketCommercialOrder" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "MarketEventPickupProof" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "MarketSandboxCheckout" x WHERE x."eventId"=st.id) OR EXISTS(SELECT 1 FROM "MarketCommercialPickupProof" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "MarketIssueGrant" x WHERE x.method='EVENT' AND x."eventRef"=st.id) OR
 EXISTS(SELECT 1 FROM "UserStageRoleGrant" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "EmailNotificationLog" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "PushMessage" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "VenueReturnReview" x WHERE x."stageId"=st.id) OR EXISTS(SELECT 1 FROM "PartnerEventDraftReview" x WHERE x."stageId"=st.id) THEN RAISE EXCEPTION 'country calendar withdrawal source or dependency changed' USING ERRCODE='23514'; END IF;
 -- No current zone policy required: correcting visibility of a previously
 -- confirmed calendar publication must remain possible when zones are revoked.
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageCalendarWithdrawal_append" BEFORE INSERT ON "CountryPartnerStageCalendarWithdrawal" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_withdraw_append();

CREATE FUNCTION usd_country_partner_calendar_withdraw_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" st JOIN "CountryPartnerStageCalendarPublication" p ON p."stageId"=st.id WHERE st.id=NEW."stageId" AND p."operationId"=NEW."publicationOperationId" AND p."receiptDigest"=NEW."publicationReceiptDigest" AND
 (st."seasonId",st."hostCountryCode",st."stageNumber",st."updatedAt",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS NOT DISTINCT FROM (NEW."seasonId",NEW."countryCode",NEW."stageNumber",NEW.revision,p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt") AND st.status='CANCELLED' AND NOT st."isDeleted" AND NOT st."registrationOpen" AND st."registrationStartsAt" IS NULL AND st."registrationEndsAt" IS NULL AND st."resultsPublishedAt" IS NULL AND st."startTimeMsk" IS NULL AND st."rulesSnapshot" IS NULL) THEN
  RAISE EXCEPTION 'unconsumed country calendar withdrawal' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryPartnerStageCalendarWithdrawal_completed" AFTER INSERT ON "CountryPartnerStageCalendarWithdrawal" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_withdraw_completed();

-- Do not allow old binaries, manual status setters or rollback paths to
-- resurrect a calendar event whose terminal withdrawal receipt exists.
-- The one matching PUBLISHED->CANCELLED transition consumes the receipt;
-- afterward the historical Stage row is immutable. No new behavior on any
-- stage without such a receipt (including all existing Russian stages).
CREATE FUNCTION usd_country_partner_keep_calendar_withdrawal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE w "CountryPartnerStageCalendarWithdrawal"%ROWTYPE;
BEGIN
 SELECT * INTO w FROM "CountryPartnerStageCalendarWithdrawal" WHERE "stageId"=OLD.id;
 IF w."operationId" IS NULL THEN RETURN NEW; END IF;
 IF OLD.status='PUBLISHED' AND OLD."updatedAt"=w."previousRevision" AND NEW.status='CANCELLED' AND NEW."updatedAt"=w.revision AND
 (to_jsonb(OLD)-'status'-'updatedAt')=(to_jsonb(NEW)-'status'-'updatedAt') THEN RETURN NEW; END IF;
 IF to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'withdrawn country calendar stage cannot be resurrected or rewritten' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "Stage_keep_country_calendar_withdrawal" BEFORE UPDATE ON "Stage" FOR EACH ROW WHEN (OLD.status='CANCELLED' OR NEW.status='CANCELLED') EXECUTE FUNCTION usd_country_partner_keep_calendar_withdrawal();

-- Direct editing and calendar publication already reject stage-specific legacy
-- judge history. Extend the same boundary to V2 without rewriting 170/173.
-- V2 active grant takes FOR SHARE on this exact Stage before its append;
-- the write locks here and in the original append triggers serialize with it.
CREATE FUNCTION usd_country_partner_stage_without_v2_judge_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='CountryPartnerStageOperation' THEN
  IF NEW.kind<>'EDIT' THEN RETURN NEW; END IF;
 END IF;
 PERFORM 1 FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 IF EXISTS(SELECT 1 FROM "CountryJudgeAssignmentOperation" WHERE "stageId"=NEW."stageId") THEN
  RAISE EXCEPTION 'country partner stage has V2 judge assignment history' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageOperation_no_v2_judge_history" BEFORE INSERT ON "CountryPartnerStageOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_without_v2_judge_history();
CREATE TRIGGER "CountryPartnerStageCalendarPublication_no_v2_judge_history" BEFORE INSERT ON "CountryPartnerStageCalendarPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_stage_without_v2_judge_history();
