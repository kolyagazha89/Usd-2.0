-- First national official protocol receipt. Expansion only, no activation or
-- backfill. Requires exact predecessor admission + measurement journals.
DO $$ BEGIN
 IF to_regclass('public."CountryNationalAdmissionWitness"') IS NULL OR to_regclass('public."CountryJudgeMeasurementCandidateV2"') IS NULL OR to_regclass('public."CountryPartnerStageRegistrationOperation"') IS NULL THEN
  RAISE EXCEPTION 'first official protocol prerequisites missing' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM "Stage" st JOIN "CountryPartnerStageRegistrationOperation" o ON o."stageId"=st.id WHERE st.status='COMPLETED' OR st."resultsPublishedAt" IS NOT NULL) THEN
  RAISE EXCEPTION 'operational national result history requires explicit adoption' USING ERRCODE='23514';
 END IF;
END; $$;
CREATE TABLE "CountryFirstOfficialProtocolPublication" (
 "operationId" uuid PRIMARY KEY,
 "stageId" text NOT NULL UNIQUE REFERENCES "Stage"(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 "seasonId" text NOT NULL,
 "countryCode" varchar(2) NOT NULL,
 "seriesCode" varchar(32) NOT NULL,
 "closeOperationId" uuid NOT NULL UNIQUE REFERENCES "CountryPartnerStageRegistrationOperation"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "calendarPublicationOperationId" uuid NOT NULL UNIQUE REFERENCES "CountryPartnerStageCalendarPublication"("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
 "actorId" text REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE RESTRICT,
 "previousRevision" timestamptz(3) NOT NULL,
 revision timestamptz(3) NOT NULL,
 "grantOperationId" uuid NOT NULL,
 "grantReceiptDigest" char(64) NOT NULL,
 "legalEvidenceDigest" char(64) NOT NULL,
 "policyDigest" char(64) NOT NULL,
 "releaseSha" char(40) NOT NULL,
 "planDigest" char(64) NOT NULL,
 results jsonb NOT NULL,
 "receiptDigest" char(64) NOT NULL,
 CHECK("stageId"~'^[A-Za-z0-9_-]{1,128}$' AND "seasonId"~'^[A-Za-z0-9_-]{1,128}$' AND "countryCode"~'^[A-Z]{2}$' AND "countryCode"<>'RU' AND "seriesCode"~'^[A-Z][A-Z0-9_-]{1,31}$' AND "seriesCode" NOT IN ('RU','INT')),
 CHECK(isfinite("previousRevision") AND isfinite(revision) AND revision>"previousRevision"),
 CHECK("grantReceiptDigest"~'^[a-f0-9]{64}$' AND "legalEvidenceDigest"~'^[a-f0-9]{64}$' AND "policyDigest"~'^[a-f0-9]{64}$' AND "releaseSha"~'^[a-f0-9]{40}$' AND "planDigest"~'^[a-f0-9]{64}$' AND "receiptDigest"~'^[a-f0-9]{64}$'),
 CHECK(jsonb_typeof(results)='array' AND jsonb_array_length(results) BETWEEN 1 AND 100)
);
CREATE INDEX "CountryFirstOfficialProtocolPublication_actorId_idx" ON "CountryFirstOfficialProtocolPublication"("actorId");
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_immutable" BEFORE UPDATE OR DELETE ON "CountryFirstOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_partner_calendar_immutable();
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_no_truncate" BEFORE TRUNCATE ON "CountryFirstOfficialProtocolPublication" FOR EACH STATEMENT EXECUTE FUNCTION usd_country_partner_calendar_immutable();

-- All fields hashed here are constrained ASCII identifiers/digests, integers,
-- or canonical timestamps. Removing JSON formatting spaces is therefore safe;
-- no free-form text is hashed by this routine. Actor is excluded intentionally
-- so its authorized FK anonymization preserves historical proof.
CREATE FUNCTION usd_country_first_official_protocol_receipt_hash(r "CountryFirstOfficialProtocolPublication") RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT encode(sha256(convert_to(replace(json_build_array('usd-country-first-official-protocol-receipt',1,r."operationId"::text,r."stageId",r."seasonId",r."countryCode",r."seriesCode",r."closeOperationId"::text,r."calendarPublicationOperationId"::text,to_char(r."previousRevision" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),to_char(r.revision AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),r."grantOperationId"::text,r."grantReceiptDigest"::text,r."legalEvidenceDigest"::text,r."policyDigest"::text,r."releaseSha"::text,r."planDigest"::text,
  (SELECT json_agg(json_build_array(x->>'resultId',x->>'registrationClassId',x->>'measurementOperationId',x->>'receiptDigest',x->>'admissionReceiptDigest',(x->>'place')::integer,x->>'recordId') ORDER BY ord) FROM jsonb_array_elements(r.results) WITH ORDINALITY AS j(x,ord)))::text,' ',''),'UTF8')),'hex');
$$;

-- Complete exact persisted evidence, not merely counts or a supplied digest.
-- This is intentionally a first-protocol-only contract: every active class has
-- a verified numeric candidate, no ties, no missing/disqualified/unsupported
-- entries. Future protocol corrections and subsequent record reconciliation
-- require a different audited transition.
CREATE FUNCTION usd_country_first_official_protocol_graph(r "CountryFirstOfficialProtocolPublication") RETURNS boolean LANGUAGE sql STABLE AS $$
 WITH requested AS (
  SELECT x,ord::int FROM jsonb_array_elements(r.results) WITH ORDINALITY j(x,ord)
 ), proved AS (
  SELECT q.ord,q.x,z.id,z.value,z.unit,z.place,rc."classId",reg.id AS "registrationId",reg."participantId",reg."carId",m."operationId" AS "measurementOperationId",rec.id AS "recordId"
  FROM requested q
  JOIN "Result" z ON z.id=q.x->>'resultId'
  JOIN "Registration" reg ON reg.id=z."registrationId" AND reg."stageId"=r."stageId" AND reg.status='ACTIVE'
  JOIN "RegistrationClass" rc ON rc.id=z."registrationClassId" AND rc.id=q.x->>'registrationClassId' AND rc."registrationId"=reg.id
  JOIN "RegistrationNumber" rn ON rn.id=rc."numberId" AND rn."registrationId"=reg.id AND rn."stageId"=reg."stageId"
  JOIN "StageClass" sc ON sc."stageId"=reg."stageId" AND sc."classId"=rc."classId" AND sc."isActive"
  JOIN "Class" cl ON cl.id=rc."classId" AND cl."isActive" AND cl.unit=z.unit
  JOIN "Direction" d ON d.id=cl."directionId" AND d."isActive"
  JOIN "Inspection" i ON i."registrationId"=reg.id AND i.status='PASSED'
  JOIN "CountryNationalAdmissionWitness" ad ON ad."registrationId"=reg.id AND ad."stageId"=r."stageId" AND ad."seasonId"=r."seasonId" AND ad."countryCode"=r."countryCode" AND ad."seriesCode"=r."seriesCode" AND ad."receiptDigest"=q.x->>'admissionReceiptDigest' AND usd_country_national_admission_safe(ad)
  JOIN "EntryFeeAssessment" fee ON fee.id=ad."assessmentId" AND fee."cycleId"=ad."cycleId"
  JOIN "CountryJudgeMeasurementCandidateV2" m ON m."operationId"::text=q.x->>'measurementOperationId' AND m."receiptDigest"=q.x->>'receiptDigest' AND m."stageId"=r."stageId" AND m."countryCode"=r."countryCode" AND m."seriesCode"=r."seriesCode" AND m."registrationId"=reg.id AND m."registrationClassId"=rc.id AND m."classId"=rc."classId" AND m."numberId"=rn.id AND m."participantId"=reg."participantId" AND m."inspectionId"=i.id AND m.value=z.value AND m.unit=z.unit AND m."actorId"=z."createdByUserId"
  LEFT JOIN "Record" rec ON rec."resultId"=z.id
  WHERE NOT z."isHistorical" AND z."verificationStatus"='NOT_REQUIRED' AND z.unit IN ('DB','MPS') AND z.place=(q.x->>'place')::integer AND z."isBest"=(z.place=1)
    AND (SELECT COALESCE(SUM(CASE WHEN f.kind='COLLECTION' THEN f."amountMinor" ELSE -f."amountMinor" END),0) FROM "EntryFeeReceipt" f WHERE f."cycleId"=ad."cycleId")=fee."totalMinor"
    AND NOT EXISTS(SELECT 1 FROM "EntryFeeReceipt" f WHERE f."cycleId"=ad."cycleId" AND f.kind='COLLECTION' AND (f.tender IS NULL OR f.tender NOT IN ('CASH','BANK_TRANSFER')))
    AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY[cl.name,cl.code,d.name]) AS labels(label) WHERE lower(regexp_replace(label,'[^[:alnum:]]','','g')) LIKE '%bassrace%' OR lower(regexp_replace(label,'[^[:alnum:]]','','g')) LIKE '%басрейс%' OR lower(regexp_replace(label,'[^[:alnum:]]','','g')) LIKE '%бассрейс%')
    AND NOT EXISTS(SELECT 1 FROM "Disqualification" dq WHERE dq."participantId"=reg."participantId" AND dq.status='ACTIVE' AND (dq.scope='FORMAT' OR dq.scope='SEASON' AND dq."seasonId"=r."seasonId" OR dq.scope='STAGE' AND dq."stageId"=r."stageId"))
    AND (z.place=1 AND rec.id=q.x->>'recordId' AND rec."seriesCode"=r."seriesCode" AND rec."seasonId"=r."seasonId" AND rec."stageId"=r."stageId" AND rec."classId"=rc."classId" AND rec."participantId"=reg."participantId" AND rec."carId"=reg."carId" AND rec.value=z.value AND rec.unit=z.unit AND rec."achievedAt"=(SELECT st.date FROM "Stage" st WHERE st.id=reg."stageId") AND rec."isCurrent" AND NOT rec."isManualOverride" OR z.place<>1 AND rec.id IS NULL AND q.x->'recordId'='null'::jsonb)
 ), ranks AS (
  SELECT p.*,row_number() OVER(PARTITION BY p."classId" ORDER BY p.value DESC) AS expected_place,row_number() OVER(ORDER BY p."classId" COLLATE "C",p.place) AS expected_order FROM proved p
 ) SELECT
  (SELECT count(*) FROM proved)=jsonb_array_length(r.results)
  AND NOT EXISTS(SELECT 1 FROM ranks WHERE place<>expected_place OR ord<>expected_order)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY "classId",value HAVING count(*)>1)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY id HAVING count(*)>1)
  AND NOT EXISTS(SELECT 1 FROM proved GROUP BY "measurementOperationId" HAVING count(*)>1)
  AND (SELECT count(*) FROM "RegistrationClass" rc JOIN "Registration" reg ON reg.id=rc."registrationId" WHERE reg."stageId"=r."stageId" AND reg.status='ACTIVE')=jsonb_array_length(r.results)
  AND NOT EXISTS(SELECT 1 FROM "Registration" reg WHERE reg."stageId"=r."stageId" AND (reg.status<>'ACTIVE' OR NOT EXISTS(SELECT 1 FROM "RegistrationClass" rc WHERE rc."registrationId"=reg.id)))
  AND NOT EXISTS(SELECT 1 FROM "StageClass" sc WHERE sc."stageId"=r."stageId" AND (NOT sc."isActive" OR NOT EXISTS(SELECT 1 FROM proved p WHERE p."classId"=sc."classId")))
  AND (SELECT count(*) FROM "Result" z JOIN "Registration" reg ON reg.id=z."registrationId" JOIN "Stage" s ON s.id=reg."stageId" JOIN "Season" se ON se.id=s."seasonId" WHERE se."seriesCode"=r."seriesCode")=jsonb_array_length(r.results)
  AND NOT EXISTS(SELECT 1 FROM "Record" rec WHERE (rec."seriesCode"=r."seriesCode" OR EXISTS(SELECT 1 FROM "Season" se WHERE se.id=rec."seasonId" AND se."seriesCode"=r."seriesCode") OR EXISTS(SELECT 1 FROM "Stage" s JOIN "Season" se ON se.id=s."seasonId" WHERE s.id=rec."stageId" AND se."seriesCode"=r."seriesCode")) AND NOT EXISTS(SELECT 1 FROM proved p WHERE p."recordId"=rec.id));
$$;

CREATE FUNCTION usd_country_first_official_protocol_append() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "Stage"%ROWTYPE; close_row "CountryPartnerStageRegistrationOperation"%ROWTYPE; pub "CountryPartnerStageCalendarPublication"%ROWTYPE; item jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('usd-first-national-protocol:'||NEW."seriesCode"));
 PERFORM pg_advisory_xact_lock(hashtext(NEW."stageId"));
 SELECT * INTO st FROM "Stage" WHERE id=NEW."stageId" FOR UPDATE;
 SELECT * INTO close_row FROM "CountryPartnerStageRegistrationOperation" WHERE "operationId"=NEW."closeOperationId" AND "stageId"=NEW."stageId" AND action='CLOSE';
 SELECT * INTO pub FROM "CountryPartnerStageCalendarPublication" WHERE "operationId"=NEW."calendarPublicationOperationId" AND "stageId"=NEW."stageId";
 IF st.id IS NULL OR close_row."operationId" IS NULL OR pub."operationId" IS NULL OR close_row."publicationOperationId"<>pub."operationId" OR NEW."legalEvidenceDigest"<>close_row."legalEvidenceDigest" OR NEW."previousRevision"<>close_row.revision OR st."updatedAt"<>close_row.revision OR st.status<>'PUBLISHED' OR st."isDeleted" OR st."registrationOpen" OR st."resultsPublishedAt" IS NOT NULL OR st."startsAt" IS NULL OR st."startsAt">CURRENT_TIMESTAMP OR st."rulesSnapshot" IS DISTINCT FROM close_row."rulesSnapshot" OR st."registrationStartsAt" IS DISTINCT FROM close_row."registrationStartsAt" OR st."registrationEndsAt" IS DISTINCT FROM close_row."registrationEndsAt" OR usd_country_stage_registration_catalog(st.id)<>close_row.classes OR (st."seasonId",st."hostCountryCode",st."stageNumber",st.name,st.city,st.date,st."eventTimeZone",st."startsAt") IS DISTINCT FROM (pub."seasonId",pub."countryCode",pub."stageNumber",pub.name,pub.city,pub."calendarDate"::timestamp+interval '12 hours',pub."timeZone",pub."startsAt") OR (NEW."seasonId",NEW."countryCode",NEW."seriesCode") IS DISTINCT FROM (pub."seasonId",pub."countryCode",pub."seriesCode") OR EXISTS(SELECT 1 FROM "StageMetadata" m WHERE m."stageId"=st.id AND m.kind='FINAL') OR EXISTS(SELECT 1 FROM "SeasonActiveFinal" f WHERE f."stageId"=st.id) OR NOT EXISTS(SELECT 1 FROM "Season" se JOIN "CompetitionSeries" cs ON cs.code=se."seriesCode" JOIN "Country" c ON c.code=cs."countryCode" WHERE se.id=NEW."seasonId" AND se.status='ACTIVE' AND se."isActive" AND cs.kind='NATIONAL' AND cs."isEnabled" AND c."isEnabled" AND cs.code=NEW."seriesCode" AND c.code=NEW."countryCode") OR NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" a JOIN "User" u ON u.id=a."userId" WHERE a."operationId"=NEW."grantOperationId" AND a."receiptDigest"=NEW."grantReceiptDigest" AND a."userId"=NEW."actorId" AND a.kind='ACTIVE_COUNTRY_ADMIN' AND a."countryCode"=NEW."countryCode" AND a."seriesCode"=NEW."seriesCode" AND u.role='PARTICIPANT' AND u."sportAuthorityMode"='SCOPED' AND u."customRoleId" IS NULL AND u."isActive" AND u."emailVerifiedAt" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "CountryPartnerAdminAuthority" n WHERE n."userId"=a."userId" AND n.generation>a.generation)) THEN
  RAISE EXCEPTION 'first official protocol authority or stage closure invalid' USING ERRCODE='23514';
 END IF;
 FOR item IN SELECT jsonb_array_elements(NEW.results) LOOP
  IF jsonb_typeof(item)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(item))<>7 OR NOT item ?& ARRAY['resultId','registrationClassId','measurementOperationId','receiptDigest','admissionReceiptDigest','place','recordId'] OR jsonb_typeof(item->'resultId')<>'string' OR jsonb_typeof(item->'registrationClassId')<>'string' OR jsonb_typeof(item->'measurementOperationId')<>'string' OR jsonb_typeof(item->'receiptDigest')<>'string' OR jsonb_typeof(item->'admissionReceiptDigest')<>'string' OR jsonb_typeof(item->'place')<>'number' OR NOT (item->>'resultId'~'^[A-Za-z0-9_-]{1,128}$' AND item->>'registrationClassId'~'^[A-Za-z0-9_-]{1,128}$' AND item->>'measurementOperationId'~'^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$' AND item->>'receiptDigest'~'^[a-f0-9]{64}$' AND item->>'admissionReceiptDigest'~'^[a-f0-9]{64}$' AND item->>'place'~'^[1-9][0-9]{0,2}$' AND (item->'recordId'='null'::jsonb OR jsonb_typeof(item->'recordId')='string' AND item->>'recordId'~'^[A-Za-z0-9_-]{1,128}$')) THEN RAISE EXCEPTION 'invalid official protocol result map' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF NEW."receiptDigest"<>usd_country_first_official_protocol_receipt_hash(NEW) OR usd_country_first_official_protocol_graph(NEW) IS DISTINCT FROM true THEN RAISE EXCEPTION 'official protocol result graph or receipt mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER "CountryFirstOfficialProtocolPublication_append" BEFORE INSERT ON "CountryFirstOfficialProtocolPublication" FOR EACH ROW EXECUTE FUNCTION usd_country_first_official_protocol_append();
CREATE FUNCTION usd_country_first_official_protocol_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "Stage" st WHERE st.id=NEW."stageId" AND st.status='COMPLETED' AND NOT st."isDeleted" AND NOT st."registrationOpen" AND st."resultsPublishedAt"=NEW.revision AND st."updatedAt"=NEW.revision AND st."seasonId"=NEW."seasonId" AND st."hostCountryCode"=NEW."countryCode") OR usd_country_first_official_protocol_graph(NEW) IS DISTINCT FROM true THEN RAISE EXCEPTION 'unconsumed official protocol receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "CountryFirstOfficialProtocolPublication_completed" AFTER INSERT ON "CountryFirstOfficialProtocolPublication" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_first_official_protocol_completed();

-- Existing RU/legacy stages unchanged. An operated national stage cannot be
-- marked COMPLETED/published without matching proof; a matching terminal stage
-- remains immutable pending a separately implemented correction lifecycle.
CREATE FUNCTION usd_country_first_official_protocol_stage_preserve() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r "CountryFirstOfficialProtocolPublication"%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" o WHERE o."stageId"=OLD.id) THEN RETURN NEW; END IF;
 SELECT * INTO r FROM "CountryFirstOfficialProtocolPublication" WHERE "stageId"=OLD.id;
 IF r."operationId" IS NULL THEN
  IF NEW.status='COMPLETED' OR NEW."resultsPublishedAt" IS NOT NULL THEN RAISE EXCEPTION 'operated national stage needs official protocol receipt' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='PUBLISHED' AND OLD."updatedAt"=r."previousRevision" AND OLD."resultsPublishedAt" IS NULL AND NEW.status='COMPLETED' AND NEW."resultsPublishedAt"=r.revision AND NEW."updatedAt"=r.revision AND (to_jsonb(OLD)-'status'-'resultsPublishedAt'-'updatedAt')=(to_jsonb(NEW)-'status'-'resultsPublishedAt'-'updatedAt') THEN RETURN NEW; END IF;
 IF to_jsonb(OLD)=to_jsonb(NEW) THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'terminal national protocol stage immutable; correction lifecycle required' USING ERRCODE='23514';
END; $$;
CREATE TRIGGER "Stage_keep_country_first_official_protocol" BEFORE UPDATE ON "Stage" FOR EACH ROW EXECUTE FUNCTION usd_country_first_official_protocol_stage_preserve();

-- A result/record for an operated national stage may be inserted only as part
-- of the receipt-consuming transaction. Old binaries/manual imports cannot
-- create stray pending canonical results first. Other stages are unchanged.
CREATE FUNCTION usd_country_first_official_result_deferred() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE registration_stage text; class_stage text; old_registration_stage text; old_class_stage text;
BEGIN
 SELECT "stageId" INTO registration_stage FROM "Registration" WHERE id=NEW."registrationId";
 SELECT r."stageId" INTO class_stage FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=NEW."registrationClassId";
 IF TG_OP='UPDATE' THEN
  SELECT "stageId" INTO old_registration_stage FROM "Registration" WHERE id=OLD."registrationId";
  SELECT r."stageId" INTO old_class_stage FROM "RegistrationClass" rc JOIN "Registration" r ON r.id=rc."registrationId" WHERE rc.id=OLD."registrationClassId";
  IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (old_registration_stage,old_class_stage)) AND to_jsonb(OLD)<>to_jsonb(NEW) THEN RAISE EXCEPTION 'published national result corrections require dedicated lifecycle' USING ERRCODE='23514'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (registration_stage,class_stage)) AND (registration_stage IS DISTINCT FROM class_stage OR NOT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p JOIN "Stage" st ON st.id=p."stageId" WHERE p."stageId"=registration_stage AND st.status='COMPLETED' AND st."resultsPublishedAt"=p.revision AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'resultId'=NEW.id AND x->>'registrationClassId'=NEW."registrationClassId"))) THEN
  RAISE EXCEPTION 'national result requires consumed official receipt' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "Result_country_first_official_protocol_receipt" AFTER INSERT OR UPDATE ON "Result" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_first_official_result_deferred();
CREATE FUNCTION usd_country_first_official_record_deferred() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE result_stage text; old_result_stage text;
BEGIN
 SELECT r."stageId" INTO result_stage FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" WHERE z.id=NEW."resultId";
 IF TG_OP='UPDATE' THEN
  SELECT r."stageId" INTO old_result_stage FROM "Result" z JOIN "Registration" r ON r.id=z."registrationId" WHERE z.id=OLD."resultId";
  IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (OLD."stageId",old_result_stage)) AND to_jsonb(OLD)<>to_jsonb(NEW) THEN RAISE EXCEPTION 'published national record reconciliation requires dedicated lifecycle' USING ERRCODE='23514'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM "CountryPartnerStageRegistrationOperation" WHERE "stageId" IN (NEW."stageId",result_stage)) AND (NEW."stageId" IS DISTINCT FROM result_stage OR NOT EXISTS(SELECT 1 FROM "CountryFirstOfficialProtocolPublication" p JOIN "Stage" st ON st.id=p."stageId" WHERE p."stageId"=result_stage AND st.status='COMPLETED' AND st."resultsPublishedAt"=p.revision AND p."seriesCode"=NEW."seriesCode" AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.results) x WHERE x->>'recordId'=NEW.id AND x->>'resultId'=NEW."resultId"))) THEN
  RAISE EXCEPTION 'national record requires consumed official receipt' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END; $$;
CREATE CONSTRAINT TRIGGER "Record_country_first_official_protocol_receipt" AFTER INSERT OR UPDATE ON "Record" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION usd_country_first_official_record_deferred();
