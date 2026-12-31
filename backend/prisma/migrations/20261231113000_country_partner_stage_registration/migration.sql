CREATE TABLE "CountryPartnerStageRegistrationOperation" (
 "operationId" uuid PRIMARY KEY, "stageId" text NOT NULL REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "publicationOperationId" uuid NOT NULL REFERENCES "CountryPartnerStageCalendarPublication"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" text REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 "grantOperationId" uuid NOT NULL, "grantReceiptDigest" char(64) NOT NULL,
 action text NOT NULL CHECK(action IN ('OPEN','CLOSE')),
 "previousRevision" timestamptz(3) NOT NULL, revision timestamptz(3) NOT NULL CHECK(revision>"previousRevision"),
 "rulesSnapshot" jsonb NOT NULL, classes jsonb NOT NULL,
 "registrationStartsAt" timestamp(3) NOT NULL, "registrationEndsAt" timestamp(3) NOT NULL CHECK("registrationEndsAt">"registrationStartsAt"),
 "legalEvidenceDigest" char(64) NOT NULL CHECK("legalEvidenceDigest"~'^[a-f0-9]{64}$'),
 "releaseSha" char(40) NOT NULL CHECK("releaseSha"~'^[a-f0-9]{40}$'),
 "requestDigest" char(64) NOT NULL CHECK("requestDigest"~'^[a-f0-9]{64}$'),
 UNIQUE("stageId",action), CHECK(jsonb_typeof(classes)='array' AND jsonb_array_length(classes) BETWEEN 1 AND 128),
 CHECK(jsonb_typeof("rulesSnapshot")='object' AND "rulesSnapshot"?'revisionId' AND "rulesSnapshot"?'blocks')
);
CREATE INDEX "CountryPartnerStageRegistrationOperation_actorId_idx" ON "CountryPartnerStageRegistrationOperation"("actorId");
CREATE TRIGGER "CountryPartnerStageRegistrationOperation_immutable" BEFORE UPDATE OR DELETE ON "CountryPartnerStageRegistrationOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryPartnerStageRegistrationOperation_no_truncate" BEFORE TRUNCATE ON "CountryPartnerStageRegistrationOperation" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE FUNCTION usd_country_stage_registration_catalog(stage_id text) RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT COALESCE(jsonb_agg(jsonb_build_object('classId',"classId",'participantLimit',"participantLimit") ORDER BY "sortOrder","classId"),'[]'::jsonb) FROM "StageClass" WHERE "stageId"=stage_id AND "isActive"
$$;
CREATE FUNCTION usd_country_stage_registration_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "Stage"%ROWTYPE; p "CountryPartnerStageCalendarPublication"%ROWTYPE; o "CountryPartnerStageRegistrationOperation"%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW."stageId"));
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 SELECT * INTO p FROM "CountryPartnerStageCalendarPublication" WHERE "operationId"=NEW."publicationOperationId" AND "stageId"=NEW."stageId";
 IF NOT FOUND OR EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarWithdrawal" WHERE "stageId"=st.id) OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."resultsPublishedAt" IS NOT NULL OR st."updatedAt"<>NEW."previousRevision" OR
 (st."seasonId",st."hostCountryCode",st."stageNumber",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS DISTINCT FROM (p."seasonId",p."countryCode",p."stageNumber",p.name,p.city,p."calendarDate"::timestamp+interval '12 hours',p."timeZone",p."startsAt") OR
 NOT EXISTS(SELECT 1 FROM "Season" s JOIN "CompetitionSeries" cs ON cs.code=s."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE s.id=st."seasonId" AND s.status='ACTIVE' AND s."isActive" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND c.code=p."countryCode" AND cs.code=p."seriesCode") OR
 NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" a JOIN "User" u ON u.id=a."userId" WHERE a."operationId"=NEW."grantOperationId" AND a."receiptDigest"=NEW."grantReceiptDigest" AND a."userId"=NEW."actorId" AND a.kind='ACTIVE_COUNTRY_ADMIN' AND a."countryCode"=p."countryCode" AND a."seriesCode"=p."seriesCode" AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND u."sportAuthorityMode"='SCOPED' AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=a."userId" AND n.generation>a.generation)) THEN
 RAISE EXCEPTION 'invalid country registration operation scope' USING ERRCODE='23514'; END IF;
 SELECT * INTO o FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=NEW."stageId" AND action='OPEN';
 IF NEW.action='OPEN' THEN
  IF FOUND OR st."registrationOpen" OR st."rulesSnapshot" IS NOT NULL OR st."registrationStartsAt" IS NOT NULL OR st."registrationEndsAt" IS NOT NULL OR p.revision<>st."updatedAt" OR EXISTS(SELECT 1 FROM "StageClass" WHERE "stageId"=st.id) OR EXISTS(SELECT 1 FROM "Registration" WHERE "stageId"=st.id) THEN RAISE EXCEPTION 'stage already operated' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT FOUND OR NOT st."registrationOpen" OR o.revision<>st."updatedAt" OR st."rulesSnapshot" IS DISTINCT FROM o."rulesSnapshot" OR st."registrationStartsAt" IS DISTINCT FROM o."registrationStartsAt" OR st."registrationEndsAt" IS DISTINCT FROM o."registrationEndsAt" OR usd_country_stage_registration_catalog(st.id)<>o.classes OR (o."rulesSnapshot",o.classes,o."registrationStartsAt",o."registrationEndsAt",o."legalEvidenceDigest") IS DISTINCT FROM (NEW."rulesSnapshot",NEW.classes,NEW."registrationStartsAt",NEW."registrationEndsAt",NEW."legalEvidenceDigest") THEN RAISE EXCEPTION 'invalid stage registration closure' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryPartnerStageRegistrationOperation_append" BEFORE INSERT ON "CountryPartnerStageRegistrationOperation" FOR EACH ROW EXECUTE FUNCTION usd_country_stage_registration_append();
CREATE FUNCTION usd_country_stage_registration_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" s WHERE s.id=NEW."stageId" AND s.status='PUBLISHED' AND NOT s."isDeleted" AND s."updatedAt"=NEW.revision AND s."registrationOpen"=(NEW.action='OPEN') AND s."rulesSnapshot"=NEW."rulesSnapshot" AND s."registrationStartsAt"=NEW."registrationStartsAt" AND s."registrationEndsAt"=NEW."registrationEndsAt" AND usd_country_stage_registration_catalog(s.id)=NEW.classes AND (SELECT count(*) FROM "StageClass" WHERE "stageId"=s.id)=jsonb_array_length(NEW.classes)) THEN RAISE EXCEPTION 'unconsumed country registration operation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryPartnerStageRegistrationOperation_completed" AFTER INSERT ON "CountryPartnerStageRegistrationOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_stage_registration_completed();
-- Prevent calendar rollback or operational catalog changes through older writers.
CREATE FUNCTION usd_country_stage_registration_preserve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o "CountryPartnerStageRegistrationOperation"%ROWTYPE;
BEGIN
 SELECT * INTO o FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=OLD.id ORDER BY CASE action WHEN 'CLOSE' THEN 2 ELSE 1 END DESC LIMIT 1;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=OLD.id) AND (NEW."registrationOpen" OR NEW."rulesSnapshot" IS NOT NULL OR NEW."registrationStartsAt" IS NOT NULL OR NEW."registrationEndsAt" IS NOT NULL) THEN RAISE EXCEPTION 'country stage registration requires operational receipt' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.status IN ('DRAFT','CANCELLED') OR NEW."isDeleted" OR (NEW."seasonId",NEW."hostCountryCode",NEW."stageNumber",NEW.name,NEW.city,NEW.date,NEW."eventTimeZone",NEW."startsAt") IS DISTINCT FROM (OLD."seasonId",OLD."hostCountryCode",OLD."stageNumber",OLD.name,OLD.city,OLD.date,OLD."eventTimeZone",OLD."startsAt") OR NEW."rulesSnapshot" IS DISTINCT FROM o."rulesSnapshot" OR NEW."registrationStartsAt" IS DISTINCT FROM o."registrationStartsAt" OR NEW."registrationEndsAt" IS DISTINCT FROM o."registrationEndsAt" OR NEW."registrationOpen"<>(o.action='OPEN') THEN RAISE EXCEPTION 'immutable country stage registration setup' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "Stage_keep_country_registration" BEFORE UPDATE ON "Stage" FOR EACH ROW EXECUTE FUNCTION usd_country_stage_registration_preserve();
CREATE FUNCTION usd_country_stage_registration_class_preserve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid text; o "CountryPartnerStageRegistrationOperation"%ROWTYPE;
BEGIN
 sid=CASE WHEN TG_OP='DELETE' THEN OLD."stageId" ELSE NEW."stageId" END;
 IF EXISTS(SELECT 1 FROM "Stage" WHERE id=sid AND "hostCountryCode" IS NOT NULL AND "hostCountryCode"<>'RU') THEN PERFORM pg_advisory_xact_lock(hashtext(sid)); END IF;
 IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=OLD."stageId") THEN RAISE EXCEPTION 'country stage class immutable' USING ERRCODE='23514'; END IF;
 SELECT * INTO o FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId"=sid AND action='OPEN';
 IF NOT FOUND AND EXISTS(SELECT 1 FROM "CountryPartnerStageCalendarPublication" WHERE "stageId"=sid) THEN RAISE EXCEPTION 'country stage catalog requires operational receipt' USING ERRCODE='23514'; END IF;
 IF FOUND THEN
  IF TG_OP<>'INSERT' OR EXISTS(SELECT 1 FROM "Stage" WHERE id=sid AND "rulesSnapshot" IS NOT NULL) THEN RAISE EXCEPTION 'country stage class immutable' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER "StageClass_keep_country_registration" BEFORE INSERT OR UPDATE OR DELETE ON "StageClass" FOR EACH ROW EXECUTE FUNCTION usd_country_stage_registration_class_preserve();
