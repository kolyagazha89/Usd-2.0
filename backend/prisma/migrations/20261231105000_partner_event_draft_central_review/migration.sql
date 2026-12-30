-- Terminal central proposal decision, disabled by a separate release gate.
-- No data backfill, Stage, User, grant, fee or publication mutation.
CREATE TYPE "PartnerEventDraftReviewDecision" AS ENUM ('APPROVED_DRAFT','REJECTED');
CREATE TABLE "PartnerEventDraftReview" (
 "operationId" UUID PRIMARY KEY, "proposalId" UUID NOT NULL UNIQUE,
 "ownerId" TEXT NOT NULL, "reviewerId" TEXT,
 decision "PartnerEventDraftReviewDecision" NOT NULL, "proposalRevision" UUID NOT NULL,
 "proposalGeneration" INTEGER NOT NULL, "proposalReceiptDigest" CHAR(64) NOT NULL,
 "authorityOperationId" UUID NOT NULL, "seasonId" TEXT NOT NULL,
 "countryCode" VARCHAR(2) NOT NULL, "seriesCode" VARCHAR(32) NOT NULL,
 "stageId" TEXT UNIQUE, "stageNumber" INTEGER, "stageUpdatedAt" TIMESTAMPTZ(3),
 reason VARCHAR(1000), "releaseSha" CHAR(40) NOT NULL, "requestDigest" CHAR(64) NOT NULL,
 "receiptDigest" CHAR(64) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "PartnerEventDraftReview_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "PartnerEventDraftProposal"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftReview_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 CONSTRAINT "PartnerEventDraftReview_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT "PartnerEventDraftReview_scope_check" CHECK ("countryCode" ~ '^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode" ~ '^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CONSTRAINT "PartnerEventDraftReview_fields_check" CHECK ("proposalGeneration" BETWEEN 1 AND 256 AND ("reviewerId" IS NULL OR "reviewerId"<>"ownerId") AND ("proposalReceiptDigest" ~ '^[a-f0-9]{64}$') AND "releaseSha" ~ '^[a-f0-9]{40}$' AND "requestDigest" ~ '^[a-f0-9]{64}$' AND "receiptDigest" ~ '^[a-f0-9]{64}$' AND (reason IS NULL OR length(btrim(reason))>0)),
 CONSTRAINT "PartnerEventDraftReview_decision_check" CHECK ((decision='APPROVED_DRAFT' AND "stageId" IS NOT NULL AND "stageNumber" IS NOT NULL AND "stageNumber" BETWEEN 1 AND 999 AND "stageUpdatedAt" IS NOT NULL) OR (decision='REJECTED' AND reason IS NOT NULL AND "stageId" IS NULL AND "stageNumber" IS NULL AND "stageUpdatedAt" IS NULL))
);
CREATE INDEX "PartnerEventDraftReview_ownerId_idx" ON "PartnerEventDraftReview"("ownerId");
CREATE INDEX "PartnerEventDraftReview_reviewerId_idx" ON "PartnerEventDraftReview"("reviewerId");
CREATE FUNCTION usd_partner_review_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='TRUNCATE' THEN RAISE EXCEPTION 'partner review cannot be truncated' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD."reviewerId" IS NOT NULL AND NEW."reviewerId" IS NULL AND (to_jsonb(OLD)-'reviewerId')=(to_jsonb(NEW)-'reviewerId') AND current_setting('usd.partner_event_draft_review_erase_user',true)=OLD."reviewerId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."reviewerId") THEN RETURN NEW; END IF;
 IF TG_OP='DELETE' AND current_setting('usd.partner_event_draft_review_erase_user',true)=OLD."ownerId" AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=OLD."ownerId") THEN RETURN OLD; END IF;
 RAISE EXCEPTION 'partner review is immutable' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "PartnerEventDraftReview_immutable" BEFORE UPDATE OR DELETE ON "PartnerEventDraftReview" FOR EACH ROW EXECUTE FUNCTION usd_partner_review_immutable();
CREATE TRIGGER "PartnerEventDraftReview_no_truncate" BEFORE TRUNCATE ON "PartnerEventDraftReview" FOR EACH STATEMENT EXECUTE FUNCTION usd_partner_review_immutable();
CREATE FUNCTION usd_partner_review_initial() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p "PartnerEventDraftProposal"%ROWTYPE; u "User"%ROWTYPE; a "PartnerEventDraftAuthority"%ROWTYPE; max_number INTEGER;
BEGIN
 PERFORM id FROM "User" WHERE id IN (NEW."ownerId",NEW."reviewerId") ORDER BY id FOR NO KEY UPDATE;
 SELECT * INTO u FROM "User" WHERE id=NEW."ownerId";
 IF NEW."reviewerId" IS NULL OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."reviewerId" AND role='ADMIN' AND "sportAuthorityMode"='LEGACY_RU' AND "customRoleId" IS NULL AND "isActive" AND "emailVerifiedAt" IS NOT NULL) THEN RAISE EXCEPTION 'review requires current central admin' USING ERRCODE='23514'; END IF;
 SELECT * INTO p FROM "PartnerEventDraftProposal" WHERE id=NEW."proposalId" FOR UPDATE;
 IF p.id IS NULL OR (p."ownerId",p.revision,p.generation,p."receiptDigest",p."authorityOperationId",p."seasonId",p."countryCode",p."seriesCode") IS DISTINCT FROM (NEW."ownerId",NEW."proposalRevision",NEW."proposalGeneration",NEW."proposalReceiptDigest",NEW."authorityOperationId",NEW."seasonId",NEW."countryCode",NEW."seriesCode") OR NOT EXISTS(SELECT 1 FROM "PartnerEventDraftOperation" op WHERE op."operationId"=p."lastOperationId" AND (op."proposalId",op."ownerId",op.generation,op.revision,op."receiptDigest",op."authorityOperationId",op."seasonId",op."countryCode",op."seriesCode",op.name,op.city,op."calendarDate",op."createdAt") IS NOT DISTINCT FROM (p.id,p."ownerId",p.generation,p.revision,p."receiptDigest",p."authorityOperationId",p."seasonId",p."countryCode",p."seriesCode",p.name,p.city,p."calendarDate",p."updatedAt")) THEN RAISE EXCEPTION 'review requires exact proposal receipt' USING ERRCODE='23514'; END IF;
 IF NEW.decision='APPROVED_DRAFT' THEN
  LOCK TABLE public."Season" IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public."Stage" IN SHARE UPDATE EXCLUSIVE MODE;
  PERFORM pg_advisory_xact_lock(hashtext('usd-stage-number'),hashtext(p."seasonId"));
  IF (SELECT count(*) FROM pg_catalog.pg_index WHERE indrelid='public."Season"'::regclass AND indisunique)<>3 OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid=i.indexrelid WHERE i.indrelid='public."Season"'::regclass AND x.relname='Season_effectiveSeries_year_key' AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate AND i.indpred IS NULL AND i.indnkeyatts=2 AND i.indnatts=2 AND pg_get_indexdef(i.indexrelid,2,true)='year' AND pg_get_indexdef(i.indexrelid,1,true)='COALESCE("seriesCode", ''RU''::character varying)' AND pg_get_expr(i.indexprs,i.indrelid)='COALESCE("seriesCode", ''RU''::character varying)') THEN RAISE EXCEPTION 'season contract not retired' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid=i.indexrelid JOIN pg_catalog.pg_am am ON am.oid=x.relam WHERE i.indrelid='public."Stage"'::regclass AND x.relname='Stage_seasonId_stageNumber_key' AND i.indisunique AND i.indisvalid AND i.indisready AND i.indimmediate AND NOT i.indisexclusion AND NOT i.indnullsnotdistinct AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=2 AND i.indnatts=2 AND am.amname='btree' AND pg_get_indexdef(i.indexrelid,1,true)='"seasonId"' AND pg_get_indexdef(i.indexrelid,2,true)='"stageNumber"') THEN RAISE EXCEPTION 'stage numbering index missing' USING ERRCODE='23514'; END IF;
  SELECT max("stageNumber") INTO max_number FROM "Stage" WHERE "seasonId"=p."seasonId";
  IF (max_number IS NOT NULL AND (max_number<1 OR max_number>=999)) OR NEW."stageNumber" IS DISTINCT FROM COALESCE(max_number,0)+1 OR EXISTS(SELECT 1 FROM "Stage" WHERE "seasonId"=p."seasonId" AND "hostCountryCode"=p."countryCode" AND name=p.name AND city IS NOT DISTINCT FROM p.city AND date>=p."calendarDate"::timestamp AND date<p."calendarDate"::timestamp+interval '1 day') THEN RAISE EXCEPTION 'review stage number or duplicate conflict' USING ERRCODE='23514'; END IF;
  SELECT * INTO a FROM "PartnerEventDraftAuthority" WHERE "userId"=NEW."ownerId" ORDER BY generation DESC LIMIT 1;
  IF u.role<>'PARTICIPANT' OR u."sportAuthorityMode"<>'SCOPED' OR NOT u."isActive" OR u."emailVerifiedAt" IS NULL OR u."customRoleId" IS NOT NULL OR a.kind IS DISTINCT FROM 'ACTIVE_DRAFT_ONLY'::"PartnerEventDraftAuthorityKind" OR a."operationId" IS DISTINCT FROM NEW."authorityOperationId" OR u."regionalReadAuthorityRevision" IS DISTINCT FROM a."calendarOperationId" OR NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" cr JOIN "RegionalStaffActivationHold" h ON h."operationId"=cr."holdOperationId" AND h."receiptDigest"=cr."holdReceiptDigest" WHERE cr."operationId"=a."calendarOperationId" AND cr."userId"=u.id AND cr.kind='ACTIVE_READ_ONLY' AND cr.role='PARTNER' AND cr."receiptDigest"=a."calendarReceiptDigest" AND cr."stageId" IS NULL AND (cr."countryCode",cr."seriesCode",cr."draftRevision")=(a."countryCode",a."seriesCode",a."draftRevision") AND h."userId"=u.id AND h.kind='PREPARED_HOLD' AND NOT EXISTS(SELECT 1 FROM "RegionalStaffReadAuthority" n WHERE n."userId"=u.id AND n.generation>cr.generation) AND NOT EXISTS(SELECT 1 FROM "RegionalStaffActivationHold" n WHERE n."userId"=u.id AND n.generation>h.generation)) OR EXISTS(SELECT 1 FROM "UserSeriesRoleGrant" WHERE "userId"=u.id) OR EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "userId"=u.id) OR NOT EXISTS(SELECT 1 FROM "RegionalStaffAssignmentDraft" d WHERE d."userId"=u.id AND d.role='PARTNER' AND d."stageId" IS NULL AND (d.revision,d."countryCode",d."seriesCode")=(a."draftRevision",a."countryCode",a."seriesCode")) OR NOT EXISTS(SELECT 1 FROM "Season" s JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE s.id=p."seasonId" AND s.year=EXTRACT(YEAR FROM p."calendarDate") AND s.status='ACTIVE' AND s."isActive" AND cs.kind='NATIONAL' AND cs.code=p."seriesCode" AND c.code=p."countryCode" AND cs."isEnabled" AND c."isEnabled") OR EXISTS(SELECT 1 FROM "Stage" WHERE id=NEW."stageId") THEN RAISE EXCEPTION 'review approval lacks exact current capability or new stage' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "PartnerEventDraftReview_initial" BEFORE INSERT ON "PartnerEventDraftReview" FOR EACH ROW EXECUTE FUNCTION usd_partner_review_initial();
CREATE FUNCTION usd_partner_review_complete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.decision='APPROVED_DRAFT' AND NOT EXISTS(SELECT 1 FROM "Stage" s JOIN "PartnerEventDraftProposal" p ON p.id=NEW."proposalId" WHERE s.id=NEW."stageId" AND s."seasonId"=NEW."seasonId" AND s."hostCountryCode"=NEW."countryCode" AND s."stageNumber"=NEW."stageNumber" AND s."updatedAt"=NEW."stageUpdatedAt" AND s.name=p.name AND s.city IS NOT DISTINCT FROM p.city AND s.date=p."calendarDate"::timestamp+interval '12 hours' AND s.status='DRAFT' AND NOT s."isDeleted" AND NOT s."registrationOpen" AND s."registrationStartsAt" IS NULL AND s."registrationEndsAt" IS NULL AND s."resultsPublishedAt" IS NULL AND s."startsAt" IS NULL AND s."eventTimeZone" IS NULL AND s."startTimeMsk" IS NULL AND s.description IS NULL AND s.venue IS NULL AND s.address IS NULL AND s.latitude IS NULL AND s.longitude IS NULL AND s."rulesSnapshot" IS NULL AND s."legacyId" IS NULL AND s."criticalNoticeBaseline" IS NULL AND s."criticalNoticeRevision"=0 AND s."criticalNoticeState"='IDLE' AND s."criticalNoticeSentAt" IS NULL AND NOT EXISTS(SELECT 1 FROM "StageMetadata" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "StageClass" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "SeasonActiveFinal" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "Registration" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "UserStageRoleGrant" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "EntryFeeParticipationCycle" WHERE "stageId"=s.id) AND NOT EXISTS(SELECT 1 FROM "StageEntryFeeTariffVersion" WHERE "stageId"=s.id)) THEN RAISE EXCEPTION 'review must create exact unopened draft' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "PartnerEventDraftReview_complete" AFTER INSERT ON "PartnerEventDraftReview" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_partner_review_complete();
CREATE FUNCTION usd_partner_review_terminal_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target UUID;
BEGIN
 IF TG_TABLE_NAME='PartnerEventDraftOperation' THEN
  target=NEW."proposalId";
  PERFORM id FROM "User" WHERE id=NEW."ownerId" FOR NO KEY UPDATE;
 ELSE target=NEW.id; END IF;
 IF EXISTS(SELECT 1 FROM "PartnerEventDraftReview" WHERE "proposalId"=target) THEN RAISE EXCEPTION 'proposal already reviewed' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "PartnerEventDraftOperation_00_review_guard" BEFORE INSERT ON "PartnerEventDraftOperation" FOR EACH ROW EXECUTE FUNCTION usd_partner_review_terminal_guard();
CREATE TRIGGER "PartnerEventDraftProposal_00_review_guard" BEFORE UPDATE ON "PartnerEventDraftProposal" FOR EACH ROW EXECUTE FUNCTION usd_partner_review_terminal_guard();
